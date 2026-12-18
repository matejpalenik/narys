"use strict"
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const variant=fs.mkdtempSync(process.env.LAB+'/private/typed-')
fs.cpSync(__dirname+'/../reference',variant+'/reference',{recursive:true})
fs.mkdirSync(variant+'/probes')
fs.copyFileSync(__dirname+'/effects.cjs',variant+'/probes/effects.cjs')
const name=variant+'/reference/baseline/codec.cjs'
const before=fs.readFileSync(name,'utf8')
const declaration='function tupleRefs(r, t) {'
assert.equal(before.split(declaration).length,2)
const after=before.replace(declaration,declaration+String.raw`
  // Only for the independently pinned deterministic TypeScript writer.
  // Match exact tuple grammar from TypeScriptSQLite, never source text or names.
  const layout = {
    'DataResource': ['logical-boundary',2,[1]],
    'sql_database.Table': ['logical-boundary',3,[1]],
    'sql_database.SqlStatementDefinition': ['source-declaration',2,[1]],
    'sql_database.TargetReference': ['source-occurrence',3,[1,2]],
    'sql_database.StatementEffect': ['contextual-finding',4,[1,3]]
  }
  if(Object.hasOwn(layout,r.kind)){
    const [policy,width,slots]=layout[r.kind]
    assert.equal(r.identity.policy,policy)
    assert.equal(t.length,width)
    assert.equal(t[0],r.kind)
    for(const slot of slots)assert.match(t[slot],/^urn:narys:sir:record:[0-9a-f]{64}$/)
    return slots
  }`).replace('static-ts-local-1','static-ts-local-1-sql-test')
fs.writeFileSync(name,after)
console.log(variant)
