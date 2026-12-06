export class TemporaryReadError extends Error {}

export function loadReport(read: () => string): string {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof TemporaryReadError)) {
      throw error;
    }
    return read();
  }
}
