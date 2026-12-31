// Scope is set by the connection owner, never by a trigger or action input.
const allowed = (operation, bundle) => {
  const configured = bundle.authData?.createScope
  // Only an explicit credential setting restricts provider permissions.
  if (configured === undefined || configured === '') return true
  if (typeof configured !== 'string') return false
  const scope = configured.trim()
  const { projectId, host, port, database } = bundle.inputData
  if (operation === 'create_cluster') {
    return (typeof projectId === 'string' || Number.isSafeInteger(projectId)) && scope === `cluster:${projectId}`
  }
  if (typeof host !== 'string' || !/^[a-z0-9.-]+$/i.test(host)) return false
  if (typeof port !== 'string' && !Number.isInteger(port)) return false
  if (!/^\d{1,5}$/.test(String(port)) || typeof database !== 'string' || !database) return false
  const target = `${host}:${port}/${database}`
  return (operation === 'create_database' && scope === `database:${target}`) ||
    (operation === 'create_table' && scope === `table:${target}`)
}

// Only pass fixed operation names from the resource definitions.
module.exports = (operation, perform) => async (z, bundle) => {
  const audit = {}
  let outcome = 'failure'
  try {
    if (!allowed(operation, bundle)) {
      audit.outcome = 'denied'
      throw new z.errors.Error('Create action outside the connection scope')
    }
    const result = await perform(z, bundle, audit)
    outcome = 'success'
    return result
  } finally {
    try {
      await z.console?.log(operation, audit.outcome || outcome)
    } catch {
      // A logging failure must not cause a retry of a completed create.
    }
  }
}
