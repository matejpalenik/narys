'use strict';
const { fs, dir, fail } = require('../publication/common.cjs');
const { implementation } = require('../qualification/reference/trust.cjs');

async function install() {
  const trust = dir + '/worker/trust';
  fs.mkdirSync(trust, { mode: 0o700 });
  fs.copyFileSync(dir + '/verify.pem', trust + '/verify.pem');
  fs.writeFileSync(trust + '/release', await implementation(), { flag: 'wx', mode: 0o600 });
}
install().catch(fail);
