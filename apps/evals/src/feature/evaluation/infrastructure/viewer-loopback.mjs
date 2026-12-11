import { Server } from 'node:net';

// The Promptfoo viewer CLI accepts a port but no bind address. Apply loopback to
// this child process's TCP listeners through Node's public listen overloads.
const listen = Server.prototype.listen;
Server.prototype.listen = function (port, ...args) {
  if (typeof port === 'number') {
    const callback = args.find((value) => typeof value === 'function');
    return listen.call(this, { port, host: '127.0.0.1' }, callback);
  }
  if (port !== null && typeof port === 'object' && typeof port.port === 'number')
    return listen.call(this, { ...port, host: '127.0.0.1' }, ...args);
  throw new Error('Promptfoo viewer expected a loopback TCP listener.');
};
