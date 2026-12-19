'use strict';
const { zstdCompressSync: zip, zstdDecompressSync: unzip } = require('node:zlib');
const { assert, hash } = require('../qualification/reference/baseline/env.cjs');
const { dbOpen } = require('../qualification/reference/ledger.cjs');

// Disposable, one generation. Never read a worker database left by another run.
// The archive stays self-contained. No staging name or ordinal escapes into it.
class Scratch {
  paths = new Map();
  symbols = new Map();
  lex = [];
  live = new Set();
  constructor(path) {
    this.db = dbOpen(path);
    this.db.exec(`CREATE TABLE chunks(k BLOB PRIMARY KEY,v BLOB NOT NULL) WITHOUT ROWID;
      CREATE TABLE slots(k BLOB PRIMARY KEY,f INTEGER NOT NULL,i INTEGER NOT NULL) WITHOUT ROWID;
      CREATE INDEX by_file ON slots(f);`);
    const q = (s) => this.db.prepare(s);
    this.insert = q('INSERT OR IGNORE INTO chunks VALUES(?,?)');
    this.pick = q('SELECT v FROM chunks WHERE k=?');
    this.register = q('INSERT INTO slots VALUES(?,?,?)');
    this.remove = q('DELETE FROM slots WHERE f=?');
    this.loc = q('SELECT f,i FROM slots WHERE k=?');
    this.discard = q('DELETE FROM chunks WHERE k=?');
    this.held = new Set();
  }
  file(path) {
    if (!this.paths.has(path))
      this.paths.set(path, { f: this.paths.size, s: hash(JSON.stringify(['file', path])), path });
    return this.paths.get(path);
  }
  symbol(key) {
    if (!this.symbols.has(key)) {
      this.symbols.set(key, this.lex.length);
      this.lex.push(key);
    }
    return this.symbols.get(key);
  }
  store(rows) {
    const raw = Buffer.from(JSON.stringify(rows));
    assert(raw.length <= 32 * 1024 * 1024, 'fragment budget exceeded');
    const id = hash(raw);
    if (!this.live.has(id) && !this.held.has(id)) this.insert.run(Buffer.from(id, 'hex'), zip(raw));
    this.live.add(id);
    return id;
  }
  read(id) {
    const row = this.pick.get(Buffer.from(id, 'hex'));
    assert(row, 'missing fragment');
    const raw = unzip(row.v, { maxOutputLength: 32 * 1024 * 1024 });
    assert.equal(hash(raw), id, 'corrupt fragment');
    return JSON.parse(raw);
  }
  finish() {
    for (const id of this.held) if (!this.live.has(id)) this.discard.run(Buffer.from(id, 'hex'));
    this.held = this.live;
    this.live = new Set();
    this.db.exec('COMMIT');
  }
  close() {
    this.db.close();
  }
}
function key(id) {
  assert.match(id, /^urn:narys:sir:record:[a-f0-9]{64}$/);
  return Buffer.from(id.slice(-64), 'hex');
}
module.exports = { Scratch, key };
