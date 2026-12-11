export function requireListenPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new RangeError('Listen port must be an integer from 1 to 65535');
  }
}
