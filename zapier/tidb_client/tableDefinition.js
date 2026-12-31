// The server parses the DDL via mysql2.execute (one prepared statement).
// Mask quoted content for the local statement boundary and target checks.
module.exports = (z, ddl, scoped) => {
  const invalid = () => {
    throw new z.errors.Error('Expected a single CREATE TABLE statement')
  }
  if (typeof ddl !== 'string') invalid()
  const sql = ddl.trim()
  let terminator = -1
  let definitionStarted = false
  let shape = ''
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]

    if (ch === '/' && sql[i + 1] === '*') {
      // TiDB emits executable comments in SHOW CREATE TABLE. Before the
      // column list they could qualify the target with another database.
      const executable = /^\/\*(?:!|T!|M!)/i.test(sql.slice(i, i + 4))
      if (executable && (!definitionStarted || terminator !== -1)) invalid()
      const end = sql.indexOf('*/', i + 2)
      if (end === -1) invalid()
      i = end + 1
      shape += ' '
    } else if (ch === '#' || (sql.startsWith('--', i) && /[\x00-\x20]/.test(sql[i + 2]))) {
      // TiDB treats a bare CR as part of the comment. Only LF ends it.
      while (i < sql.length && sql[i] !== '\n') i++
      shape += ' '
    } else if (terminator !== -1) {
      if (!/\s/.test(ch)) invalid()
    } else if (ch === ';') {
      terminator = i
    } else if (ch === "'" || ch === '"' || ch === '`') {
      while (++i < sql.length) {
        if (sql[i] === '\\' && ch !== '`') i++
        else if (sql[i] === ch && sql[i + 1] === ch) i++
        else if (sql[i] === ch) break
      }
      if (i >= sql.length) invalid()
      shape += ch === '`' ? 'identifier' : '?'
    } else {
      if (ch === '(') definitionStarted = true
      shape += ch
    }
  }
  const prefix = /^\s*create\s+(?:(?:global\s+)?temporary\s+)?table\s+(?:if\s+not\s+exists\s+)?/i.exec(shape)
  if (!prefix) invalid()
  // A scoped action must not override the connection's database.
  if (scoped && !/^[\w$\u0080-\uffff]+\s*\(/.test(shape.slice(prefix[0].length))) invalid()
  return terminator === -1 ? sql : sql.slice(0, terminator).trimEnd()
}
