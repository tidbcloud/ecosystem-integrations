// Each ID occupies exactly one URL path segment. Keep large IDs as strings.
module.exports = (z, id, kind) => {
  if (typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id)) return id
  if (Number.isSafeInteger(id) && id >= 0) return String(id)
  throw new z.errors.Error(`Invalid ${kind} ID`)
}
