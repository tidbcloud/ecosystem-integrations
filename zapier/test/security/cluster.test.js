/* globals expect, jest, test */

const create = require('../../resources/cluster').create.operation.perform
const inputData = {
  projectId: '123',
  clusterName: 'Test1',
  region: 'us-west-2',
  clientIp: '192.0.2.10',
  tidbPassword: 'test-password',
}

test.each([
  { tidbPassword: '' },
  { tidbPassword: '        ' },
  { tidbPassword: 'short' },
  { tidbPassword: 'a'.repeat(65) },
  { clientIp: undefined },
  { clientIp: '0.0.0.0/0' },
  { clientIp: '999.0.0.1' },
  { projectId: '../' },
  { clusterName: 'bad!' },
  { region: 'unknown' },
])('rejects invalid provisioning input before making a request %j', async invalid => {
  const request = jest.fn()
  await expect(create({ request }, { inputData: { ...inputData, ...invalid }, authData: {} })).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})

test('sends an explicit single-host allowlist and the supplied password', async () => {
  const request = jest.fn().mockResolvedValue({ data: { id: '123' } })
  await create({ request }, { inputData, authData: {} })
  expect(request.mock.calls[0][0].body.config).toEqual({
    root_password: inputData.tidbPassword,
    ip_access_list: [{ cidr: '192.0.2.10/32' }],
  })
})
