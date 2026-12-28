// Only pass fixed operation names from the resource definitions.
module.exports = (operation, perform) => async (z, bundle) => {
  const audit = {}
  let outcome = 'failure'
  try {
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
