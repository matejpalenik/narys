'use strict';
// A separate event loop keeps the synchronous bridge from stalling the
// clock. Delay server bytes once per arrival, not once per stream chunk.
const net = require('node:net');
const { Worker, workerData, parentPort } = require('node:worker_threads');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const host = '127.0.0.1';
function link(client, port, ms) {
  const server = net.connect({ host, port });
  const queue = [];
  let bytes = 0,
    timer,
    waiting = false,
    closed = false,
    ended = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    client.destroy();
    server.destroy();
  }
  function flush() {
    if (closed || waiting) return;
    clearTimeout(timer);
    while (queue.length) {
      const { at, data } = queue[0];
      const delay = at - performance.now();
      if (delay > 0) {
        timer = setTimeout(flush, Math.ceil(delay));
        break;
      }
      queue.shift();
      bytes -= data.length;
      if (!client.write(data)) {
        waiting = true;
        server.pause();
        client.once('drain', () => {
          waiting = false;
          flush();
        });
        return;
      }
    }
    if (bytes < 1024 * 1024) server.resume();
    if (ended && !queue.length) client.end();
  }
  client.setNoDelay(true);
  server.setNoDelay(true);
  client.on('error', stop).on('close', stop);
  server.on('error', stop).on('end', () => {
    ended = true;
    flush();
  });
  client.pipe(server);
  server.on('data', (data) => {
    bytes += data.length;
    queue.push({ at: performance.now() + ms, data });
    if (bytes >= 1024 * 1024) server.pause();
    if (queue.length === 1) flush();
  });
}
async function relay(port, ms) {
  assert(Number.isSafeInteger(port) && port > 0 && port < 65536);
  assert(Number.isSafeInteger(ms) && ms >= 0 && ms <= 100);
  const worker = new Worker(__filename, { workerData: { port, ms }, execArgv: [] });
  const [local] = await once(worker, 'message');
  return { port: local, close: () => worker.terminate() };
}
if (require.main === module && parentPort) {
  const { port, ms } = workerData;
  const server = net.createServer((client) => link(client, port, ms));
  server.listen(0, host, () => parentPort.postMessage(server.address().port));
}
module.exports = { relay };
