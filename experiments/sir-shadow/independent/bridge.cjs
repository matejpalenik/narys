'use strict';
// A single private database connection per synchronous projection worker.
// Use bounded one-at-a-time requests. A timeout destroys this channel.
const {
  Worker,
  MessageChannel,
  receiveMessageOnPort,
  workerData,
  isMainThread,
} = require('node:worker_threads');
const { connect } = require('./database.cjs');
async function server({ settings, port, status }) {
  const db = await connect(settings);
  const reply = (data) => {
    port.postMessage(data);
    Atomics.store(status, 0, 1);
    Atomics.notify(status, 0);
  };
  port.on('message', async (q) => {
    try {
      if (!q) {
        await db.end();
        port.close();
        return;
      }
      const table = q.aux ? 'compat' : 'block';
      const r = await db.query({
        name: 'fetch_' + table,
        text: 'select v from compact.' + table + ' where space=$1 and first_n<=$2 and key=$3',
        values: [q.space, q.n, q.k],
      });
      reply(r.rows[0]?.v ?? null);
    } catch {
      reply(null);
    }
  });
}
function channel(settings) {
  const { port1, port2 } = new MessageChannel(),
    status = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(__filename, {
    workerData: { settings, status, port: port2 },
    transferList: [port2],
    execArgv: [],
  });
  let failed = false;
  worker.on('error', () => {
    failed = true;
  });
  worker.on('exit', () => {
    failed = true;
  });
  return {
    get(p, k, aux) {
      if (failed) throw Error('reader offline');
      Atomics.store(status, 0, 0);
      port1.postMessage({ space: p.space, n: p.n, k, aux });
      if (Atomics.wait(status, 0, 0, 10000) === 'timed-out') {
        failed = true;
        void worker.terminate();
        throw Error('block timeout');
      }
      const v = receiveMessageOnPort(port1)?.message;
      if (!v) throw Error('unavailable block');
      return { v };
    },
    async close() {
      if (!failed) {
        const done = new Promise((resolve) => worker.once('exit', resolve));
        port1.postMessage(null);
        await done;
      }
      port1.close();
    },
  };
}
if (!isMainThread && workerData?.port)
  server(workerData).catch(() => {
    process.exitCode = 1;
    workerData.port.close();
  });
module.exports = { channel };
