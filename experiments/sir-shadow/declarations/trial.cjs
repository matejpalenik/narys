'use strict';
const { adapt } = require('../receipts/adapter.cjs');
const { Session } = require('./session.cjs');
const { lanes } = require('./store.cjs');

adapt(
  '../graph-delta/trial.cjs',
  [
    ["const { Session } = require('./session.cjs');", ''],
    [
      'const pages = new Map();',
      `const pages = new Map();
    const stripes=Object.fromEntries(lanes.map(k=>[k,{unique:0,loaded:0,fetches:0,bytes:0}]));
    const stores={archive:new Set(),replay:new Set()};
    const physical={archive:0,replay:0};`,
    ],
    [
      'const value = get.call(this, type, key);',
      `
    const before=this.byteReads;
    const value = get.call(this, type, key);`,
    ],
    [
      "if (type === 'members') pages.set(key, value.length);",
      `
    assert.notEqual(type,'members','mixed member page read');
    if(lanes.includes(type)){
      const stats=stripes[type];
      if(!pages.has(key)) stats.unique+=value.length;
      pages.set(key,value.length);
      const store=this.dir===process.argv[2]?'archive':'replay';
      if(!stores[store].has(key))physical[store]+=value.length;
      stores[store].add(key);
      if(this.byteReads>before){
        stats.loaded+=value.length;
        stats.fetches++;
        stats.bytes+=this.byteReads-before;
      }
    }`,
    ],
    [
      "['./export.cjs', '../qualification/reference/reduce.cjs']",
      "['../declarations/export.cjs','./export.cjs', '../qualification/reference/reduce.cjs']",
    ],
    ['memberBlocks: pages.size,', 'stripes,physical,memberBlocks: pages.size,'],
  ],
  { Session, lanes },
);
