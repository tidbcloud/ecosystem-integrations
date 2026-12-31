const pathId = require('../tidb_client/pathId')
const auditCreate = require('../tidb_client/auditCreate')
// get a list of tables
const query = require('../tidb_client/PromiseClient')
const request = require('../tidb_client/TiDBCloudClient')
const performList = async (z, bundle) => {
  const host = bundle.inputData.host
  const port = bundle.inputData.port
  const user = bundle.inputData.user
  const tidbPassword = bundle.inputData.tidbPassword
  const database = bundle.inputData.database

  const [rows, error] = await query(
    host,
    user,
    port,
    tidbPassword,
    database,
    `select tidb_table_id,table_name from information_schema.tables where table_schema = ?`,
    [database],
  )
  if (error) {
    throw new z.errors.Error(`Execute SQL error: ${error}`)
  }

  const result = []
  for (let i = 0; i < rows.length; i++) {
    result[i] = { id: rows[i].tidb_table_id, name: rows[i].table_name }
  }
  return result
}

// Restrict this action to a single local table definition. The driver also uses
// single-statement execution. Exclude comments, quoted strings and query sources.
const tableDefinition = (z, ddl) => {
  const statement = typeof ddl === 'string' ? ddl.trim().replace(/;$/, '').trimEnd() : ''
  const prefix = /^create\s+table\s+(?:if\s+not\s+exists\s+)?(?:[a-z_][a-z0-9_]*|`[a-z0-9_]+`)\s*\(/i
  if (
    !prefix.test(statement) || !statement.endsWith(')') ||
    /[^a-z0-9_`(),\s]/i.test(statement) ||
    /\b(select|like|references|as|values)\b/i.test(statement)
  ) {
    throw new z.errors.Error('Expected a single CREATE TABLE definition in the selected database')
  }
  // Nothing may follow the outer column list, including a query or table options.
  let depth = 0
  for (let i = statement.indexOf('('); i < statement.length; i++) {
    if (statement[i] === '(') depth++
    if (statement[i] === ')') depth--
    if (depth === 0 && i !== statement.length - 1) throw new z.errors.Error('Unexpected CREATE TABLE suffix')
  }
  if (depth !== 0) throw new z.errors.Error('Unbalanced CREATE TABLE definition')
  return statement
}

// creates a new table
const performCreate = async (z, bundle) => {
  const host = bundle.inputData.host
  const port = bundle.inputData.port
  const user = bundle.inputData.user
  const tidbPassword = bundle.inputData.tidbPassword
  const database = bundle.inputData.database

  const ddl = tableDefinition(z, bundle.inputData.tableDDL)
  const [rows, error] = await query(host, user, port, tidbPassword, database, ddl)
  if (error) {
    throw new z.errors.Error(`Execute SQL error: ${error}`)
  }

  return Object.create(null)
}

// find a table
const performSearch = async (z, bundle) => {
  const host = bundle.inputData.host
  const port = bundle.inputData.port
  const user = bundle.inputData.user
  const tidbPassword = bundle.inputData.tidbPassword
  const database = bundle.inputData.database

  const [rows, error] = await query(
    host,
    user,
    port,
    tidbPassword,
    database,
    `select table_name from information_schema.tables where table_schema = ? and table_name = ?`,
    [database, bundle.inputData.table],
  )
  if (error) {
    throw new z.errors.Error(`Execute SQL error: ${error}`)
  }
  if (rows.length !== 0) {
    return [{ table: rows[0].table_name }]
  }
  return []
}

const computedFields = async (z, bundle) => {
  if (bundle.inputData.clusterId === undefined) {
    return []
  }
  const response = await request(
    z,
    `https://api.tidbcloud.com/api/v1beta/projects/${pathId(z, bundle.inputData.projectId, 'project')}/clusters/${
      pathId(z, bundle.inputData.clusterId, 'cluster')
    }`,
    bundle.authData.username,
    bundle.authData.password,
  )
  const host = response.data.status.connection_strings.standard.host
  const port = response.data.status.connection_strings.standard.port
  const user = response.data.status.connection_strings.default_user

  return [
    {
      key: 'connection',
      label: 'Connection',
      children: [
        { key: 'host', required: true, label: 'TiDB Host', default: host },
        { key: 'port', required: true, label: 'TiDB Port', default: port },
        { key: 'user', required: true, label: 'TiDB User', default: user },
        {
          key: 'tidbPassword',
          required: true,
          type: 'password',
          label: 'TiDB Password',
        },
      ],
    },
  ]
}

module.exports = {
  // see here for a full list of available properties:
  // https://github.com/zapier/zapier-platform/blob/master/packages/schema/docs/build/schema.md#resourceschema
  key: 'table',
  noun: 'Table',

  list: {
    display: {
      label: 'New Table',
      description: 'Triggers when a new table is created in a given database.',
    },
    operation: {
      perform: performList,
      // `inputFields` defines the fields a user could provide
      // Zapier will pass them in as `bundle.inputData` later. They're optional on triggers, but required on searches and creates.
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
          altersDynamicFields: true,
        },
        {
          key: 'clusterId',
          required: true,
          label: 'Cluster Name',
          dynamic: 'clusterList.id.name',
          helpText: 'Select your cluster name!',
          altersDynamicFields: true,
        },
        computedFields,
        {
          key: 'database',
          required: true,
          label: 'Database',
          dynamic: 'databaseList.name.name',
          altersDynamicFields: true,
          helpText: ' Select your database name!',
        },
      ],
    },
  },

  create: {
    display: {
      label: 'Create Table',
      description: 'Creates a new table.',
    },
    operation: {
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
        },
        {
          key: 'clusterId',
          required: true,
          label: 'Cluster Name',
          dynamic: 'clusterList.id.name',
          helpText: 'Select your cluster name!',
          altersDynamicFields: true,
        },
        computedFields,
        {
          key: 'database',
          required: true,
          label: 'Database Name',
          dynamic: 'databaseList.name.name',
          altersDynamicFields: true,
          helpText: 'Select your Database name!',
        },
        {
          key: 'tableDDL',
          required: true,
          label: 'Table DDL',
          helpText: 'Use CREATE TABLE name (id INT PRIMARY KEY). No comments, strings, queries or qualified names.',
        },
      ],
      perform: auditCreate('create_table', performCreate),
    },
  },

  search: {
    display: {
      label: 'Find Table',
      description: 'Finds an existing table.',
    },
    operation: {
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
        },
        {
          key: 'clusterId',
          required: true,
          label: 'Cluster Name',
          dynamic: 'clusterList.id.name',
          helpText: 'Select your cluster name!',
          altersDynamicFields: true,
        },
        computedFields,
        {
          key: 'database',
          required: true,
          label: 'Database name',
          dynamic: 'databaseList.name.name',
          altersDynamicFields: true,
          helpText: 'Select your Database name!',
        },
        {
          key: 'table',
          required: true,
          label: 'The table you want to search.',
        },
      ],
      perform: performSearch,
    },
  },

  // In cases where Zapier needs to show an example record to the user, but we are unable to get a live example
  // from the API, Zapier will fallback to this hard-coded sample. It should reflect the data structure of
  // returned records, and have obvious placeholder values that we can show to any user.
  // In this resource, the sample is reused across all methods
  sample: {
    id: 1,
    name: 'Test',
  },

  // If fields are custom to each user (like spreadsheet columns), `outputFields` can create human labels
  // For a more complete example of using dynamic fields see
  // https://github.com/zapier/zapier-platform/tree/master/packages/cli#customdynamic-fields
  // Alternatively, a static field definition can be provided, to specify labels for the fields
  // In this resource, these output fields are reused across all resources
  outputFields: [],
}
