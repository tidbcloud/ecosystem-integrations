/* globals beforeEach, expect, jest, test */
jest.mock('../../tidb_client/PromiseClient', () => jest.fn())
const sdkErrors = require('zapier-platform-core/src/errors')
const query = require('../../tidb_client/PromiseClient')
const cluster = require('../../resources/cluster')
const database = require('../../resources/database')
const table = require('../../resources/table')

const z = { errors: { Error }, request: jest.fn(), console: { log: jest.fn() } }
const run = (perform, input) =>
  perform(z, {
    authData: {},
    inputData: { projectId: '9007199254740993', clusterName: 'Ab-1', tidbPassword: 'sentinel', ...input },
  })
const create = cluster.create.operation.perform

beforeEach(() => {
  jest.resetAllMocks()
  z.request.mockResolvedValue({ status: 200, data: { id: 1, items: [] } })
  query.mockResolvedValue([[], undefined])
})

test('create validates names without coercion or trimming before sending', async () => {
  for (const clusterName of ['abc', '-abc', 'abc-', 'ab c', 'abcd\n', '中文ab', 'a'.repeat(65), ['abcd'], 1234, null]) {
    await expect(run(create, { clusterName })).rejects.toThrow('Invalid cluster name')
    expect(z.console.log).toHaveBeenLastCalledWith('create_cluster', 'validation_failed')
  }
  expect(z.request).not.toHaveBeenCalled()
  for (const clusterName of ['Ab-1', 'a'.repeat(64)]) {
    await expect(run(create, { clusterName })).resolves.toEqual({ id: 1, name: clusterName })
    expect(z.request).toHaveBeenLastCalledWith(expect.objectContaining({
      method: 'POST',
      url: 'https://api.tidbcloud.com/api/v1beta/projects/9007199254740993/clusters',
      body: expect.objectContaining({ name: clusterName }),
    }))
    expect(z.console.log).toHaveBeenLastCalledWith('create_cluster', 'accepted')
  }
})

test('IDs are single path segments on browse, create and connection lookups', async () => {
  for (const projectId of [undefined, '', '..', 'a/b', 'a?b', 'a#b', '%2f', ['abc'], -1, 2 ** 53]) {
    for (const perform of [cluster.list.operation.perform, cluster.search.operation.perform, create]) {
      await expect(run(perform, { projectId })).rejects.toThrow('Invalid project ID')
    }
  }
  expect(z.console.log.mock.calls).toEqual(Array(10).fill(['create_cluster', 'validation_failed']))
  for (const resource of [database, table]) {
    const fields = resource.create.operation.inputFields.find(field => typeof field === 'function')
    await expect(run(fields, { projectId: '..', clusterId: 1 })).rejects.toThrow('Invalid project ID')
    await expect(run(fields, { clusterId: 'a/b' })).rejects.toThrow('Invalid cluster ID')
  }
  expect(z.request).not.toHaveBeenCalled()
})

test('listing does not grant create access or retry a denied POST', async () => {
  await run(cluster.list.operation.perform, { projectId: 42 })
  expect(z.request.mock.calls[0][0].url).toMatch(/projects\/42\/clusters$/)
  const denied = new sdkErrors.ResponseError({
    status: 403,
    headers: new Map(),
    request: { url: 'private' },
    content: 'private response',
  })
  z.request.mockRejectedValueOnce(denied)
  await expect(run(create, { projectId: 42 })).rejects.toBe(denied)
  expect(z.request).toHaveBeenCalledTimes(2)
  expect(z.console.log.mock.calls).toEqual([['create_cluster', 'rejected']])
})

test.each([
  [new sdkErrors.Error('private', 'AuthenticationError', 401), 'rejected'],
  [new sdkErrors.ResponseError({ status: 503, headers: new Map(), request: {} }), 'unknown'],
  [new sdkErrors.ResponseError({ status: 408, headers: new Map(), request: {} }), 'unknown'],
  [Object.assign(new Error('private'), { code: 'ETIMEDOUT' }), 'unknown'],
  [Object.assign(new Error('malformed'), { name: 'ResponseError' }), 'unknown'],
  [new Error('{"status":403}'), 'unknown'],
])('preserve thrown error and emit one safe outcome %#', async (error, outcome) => {
  z.request.mockRejectedValueOnce(error)
  await expect(run(create)).rejects.toBe(error)
  expect(z.request).toHaveBeenCalledTimes(1)
  expect(z.console.log.mock.calls).toEqual([['create_cluster', outcome]])
})

test.each([[202, 'accepted'], [403, 'rejected'], [503, 'unknown'], [undefined, 'unknown']])(
  'audit resolved status %s without changing the returned object',
  async (status, outcome) => {
    z.request.mockResolvedValueOnce({ status, data: { id: 123 } })
    z.console.log.mockRejectedValueOnce(new Error('unavailable'))
    await expect(run(create)).resolves.toEqual({ id: 123, name: 'Ab-1' })
    expect(z.request).toHaveBeenCalledTimes(1)
    expect(z.console.log.mock.calls).toEqual([['create_cluster', outcome]])
  },
)

test.each([[database, 'create_database'], [table, 'create_table']])(
  'audit only action and outcome for $key',
  async (resource, action) => {
    const perform = resource.create.operation.perform
    const input = { database: 'private_name', tableDDL: 'CREATE TABLE users (id INT)' }
    await run(perform, input)
    if (resource === table) expect(query.mock.calls[0][5]).toBe(input.tableDDL)
    query.mockResolvedValueOnce([undefined, 'private error'])
    await expect(run(perform, input)).rejects.toThrow()
    expect(z.console.log.mock.calls).toEqual([[action, 'success'], [action, 'failure']])
    z.console.log.mockRejectedValueOnce(new Error('logger unavailable'))
    await run(perform, input)
    expect(query).toHaveBeenCalledTimes(3)
  },
)

test('create table rejects unrelated or multiple statements', async () => {
  const perform = table.create.operation.perform
  for (
    const tableDDL of [
      'DROP TABLE users',
      'CREATE TABLE users (id INT); DROP TABLE users',
      "CREATE TABLE users (name VARCHAR(30) DEFAULT 'ok'); DROP TABLE users",
      'CREATE TABLE users (id INT); /*T! SELECT (1) */',
      'CREATE TABLE users (id INT); /*! SELECT (1) */',
      'CREATE TABLE users (id INT); /* done */ DROP TABLE users',
      'CREATE TABLE users (id INT); -- done\nDROP TABLE users',
      'CREATE TABLE users (id INT);;',
      'CREATE TABLE s1 /*T! .x */ (id INT)',
      'CREATE TABLE `s(1` /* ( */ /*! .x */ (id INT)',
      "CREATE TABLE users (name VARCHAR(20) DEFAULT 'unfinished)",
      'CREATE TABLE users (id INT) /* unfinished',
      ['CREATE TABLE users (id INT)'],
    ]
  ) {
    await expect(run(perform, { tableDDL })).rejects.toThrow('Expected a single CREATE TABLE')
  }
  expect(query).not.toHaveBeenCalled()
})

test.each([
  'CREATE TABLE t (id INT) ENGINE=InnoDB',
  'CREATE GLOBAL TEMPORARY TABLE t (id INT) ON COMMIT DELETE ROWS',
  'CREATE TABLE t (id BIGINT /*T![auto_rand] AUTO_RANDOM(5) */ PRIMARY KEY)',
  "CREATE TABLE t (name VARCHAR(10) DEFAULT 'ok')",
  "CREATE TABLE t (name VARCHAR(10) DEFAULT 'a;b''c') COMMENT='test;value'",
  'CREATE TABLE IF NOT EXISTS users (id INT(11) NOT NULL, PRIMARY KEY (id)) PARTITION BY HASH(id)',
  'CREATE TABLE db.users (id INT, FOREIGN KEY (id) REFERENCES parent(id))',
  'CREATE TABLE `user data` (id INT /* column */)',
])('preserve valid DDL: %s', async ddl => {
  await run(table.create.operation.perform, { tableDDL: ddl + ' ;' })
  expect(query.mock.calls[0][5]).toBe(ddl)
})

test.each(['-- done', '# done', '/* done */', '/* done */ -- done'])('allow trailing comments: %s', async comment => {
  const ddl = 'CREATE TABLE t (id INT)'
  await run(table.create.operation.perform, { tableDDL: ddl + '; ' + comment })
  expect(query.mock.calls[0][5]).toBe(ddl)
})

test('accept TiDB SHOW CREATE TABLE output without letting comments change the scoped target', async () => {
  const ddl = [
    'CREATE TABLE `t` (',
    '  `id` bigint NOT NULL,',
    '  PRIMARY KEY (`id`) /*T![clustered_index] CLUSTERED */',
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin',
  ].join('\n')
  const perform = table.create.operation.perform
  const authData = { createScope: ' table:db.example:4000/orders ' }
  const inputData = { host: 'db.example', port: 4000, database: 'orders', tableDDL: ddl }
  await perform(z, { authData, inputData })
  expect(query.mock.calls[0][5]).toBe(ddl)
  inputData.tableDDL = 'CREATE TABLE s1 /*T! .x */ (id INT)'
  await expect(perform(z, { authData, inputData })).rejects.toThrow('Expected a single CREATE TABLE')
  expect(query).toHaveBeenCalledTimes(1)
})

test.each(['--', '#'])('scoped table creation ends %s comments only at LF', async marker => {
  const perform = table.create.operation.perform
  const authData = { createScope: 'table:db.example:4000/orders' }
  const inputData = { host: 'db.example', port: 4000, database: 'orders' }
  const createTable = tableDDL => perform(z, { authData, inputData: { ...inputData, tableDDL } })

  await expect(createTable(`CREATE TABLE ${marker} \rsafe (\nother.r1 (id INT)`))
    .rejects.toThrow('Expected a single CREATE TABLE')
  expect(query).not.toHaveBeenCalled()

  const local = `CREATE TABLE ${marker} comment\r\nusers (id INT)`
  await createTable(local)
  expect(query.mock.calls[0][5]).toBe(local)
})

test('empty scope keeps provider authorization for existing and new connections', async () => {
  await create(z, { authData: { createScope: '' }, inputData: { clusterName: 'Ab-1', projectId: '42' } })
  expect(z.request).toHaveBeenCalledTimes(1)
})

test('only connection owners can scope create actions to a project or database target', async () => {
  const inputData = {
    projectId: '42',
    clusterName: 'Ab-1',
    host: 'db.example',
    port: 4000,
    database: 'orders',
    tableDDL: 'CREATE TABLE users (id INT)',
    createScope: 'cluster:42',
  }
  const invoke = (perform, createScope) => perform(z, { authData: { createScope }, inputData })
  for (const scope of ['none', '   ', 'cluster:43', 'table:db.example:4000/orders']) {
    await expect(invoke(create, scope)).rejects.toThrow('outside the connection scope')
  }
  const addTable = table.create.operation.perform
  for (
    const scope of ['none', 'database:db.example:4000/orders', 'table:db.example:4000/other', 'table:other:4000/orders']
  ) {
    await expect(invoke(addTable, scope)).rejects.toThrow('outside the connection scope')
  }
  expect(z.request).not.toHaveBeenCalled()
  expect(query).not.toHaveBeenCalled()
  expect(z.console.log).toHaveBeenCalledWith('create_table', 'denied')
  for (const tableDDL of ['CREATE TABLE db.users (id INT)', 'CREATE TABLE `db` /* comment */ .users (id INT)']) {
    await expect(addTable(z, {
      authData: { createScope: 'table:db.example:4000/orders' },
      inputData: { ...inputData, tableDDL },
    })).rejects.toThrow('Expected a single CREATE TABLE')
  }
  expect(query).not.toHaveBeenCalled()
  await invoke(create, ' cluster:42 ')
  await invoke(addTable, 'table:db.example:4000/orders')
  await invoke(database.create.operation.perform, 'database:db.example:4000/orders')
  expect(z.request).toHaveBeenCalledTimes(1)
  expect(query).toHaveBeenCalledTimes(2)
})
