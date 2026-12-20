'use strict';
const { generateKeyPairSync, randomBytes } = require('node:crypto');
const { fs, assert, fail } = require('../publication/common.cjs');
const { setup } = require('../standalone-worker/prepare.cjs');

function createIssuer(root, save) {
  const pair = generateKeyPairSync('ed25519');
  save('verify.pem', pair.publicKey.export({ type: 'spki', format: 'pem' }));
  fs.writeFileSync(
    root + '/signer/issuer.pem',
    pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { flag: 'wx', mode: 0o600 },
  );
}
async function install(db, publisher) {
  assert.match(publisher, /^narys_publisher_[0-9a-f]{32}$/);
  await db.query(
    fs.readFileSync(__dirname + '/schema.sql', 'utf8').replaceAll('__publisher__', publisher),
  );
}
async function provision(db, space, visitor) {
  visitor.user = 'source_' + randomBytes(16).toString('hex');
  visitor.password = randomBytes(32).toString('hex');
  await db.query(
    `create role ${visitor.user} login in role browsers password '${visitor.password}'`,
  );
  await db.query('insert into compact.permit(space,principal) values ($1,$2)', [
    space,
    visitor.user,
  ]);
  await db.query('insert into compact.head(space) values ($1)', [space]);
}
async function empty(db) {
  const state = {};
  for (const t of [
    'compact.pin',
    'compact.block',
    'compact.compat',
    'native.base',
    'native.sir_snapshot',
    'native.delivery',
  ]) {
    assert.equal((await db.query('select 1 from ' + t + ' limit 1')).rowCount, 0);
    state[t] = 0;
  }
  return state;
}
setup({ createIssuer, install, provision, empty }).catch(fail);
