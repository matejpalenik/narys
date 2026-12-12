/** Reports that a stream reached its allowed byte count before it ended. */
export class BodyByteLimitError extends Error {
  public constructor() {
    super('The body exceeds the allowed byte limit.');
    this.name = 'BodyByteLimitError';
  }
}

/** Reads a transport body while enforcing the actual streamed bytes and request signal. */
export class BoundedBody {
  private constructor() {}

  public static async read(
    body: ReadableStream<Uint8Array> | null,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    signal.throwIfAborted();
    if (body === null) return new Uint8Array();
    const reader = body.getReader();
    const abort = () => {
      void reader.cancel(signal.reason).catch(() => undefined);
    };
    signal.addEventListener('abort', abort, { once: true });
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) {
          void reader.cancel().catch(() => undefined);
          throw new BodyByteLimitError();
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return bytes;
    } finally {
      signal.removeEventListener('abort', abort);
      reader.releaseLock();
    }
  }
}
