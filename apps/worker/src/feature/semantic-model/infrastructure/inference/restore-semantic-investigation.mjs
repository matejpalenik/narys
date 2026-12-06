import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

// This module runs in the hosted sandbox before any repository file is used.
class ArchiveReader {
  #buffer = Buffer.alloc(0);

  constructor(chunks) {
    this.chunks = chunks[Symbol.asyncIterator]();
  }

  async #fill() {
    if (this.#buffer.length !== 0) return true;
    const { done, value } = await this.chunks.next();
    if (done) return false;
    this.#buffer = value;
    return true;
  }

  #take(count) {
    const chunk = this.#buffer.subarray(0, count);
    this.#buffer = this.#buffer.subarray(count);
    return chunk;
  }

  async manifest() {
    const chunks = [];
    while (await this.#fill()) {
      const newline = this.#buffer.indexOf(10);
      if (newline >= 0) {
        chunks.push(this.#take(newline));
        this.#take(1);
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
      }
      chunks.push(this.#take(this.#buffer.length));
    }
    throw new Error('Missing archive manifest');
  }

  async *read(count) {
    let remaining = count;
    while (remaining > 0) {
      if (!(await this.#fill())) throw new Error('Truncated investigation file');
      const bytes = this.#take(Math.min(remaining, this.#buffer.length));
      remaining -= bytes.length;
      yield bytes;
    }
  }

  async complete() {
    if (await this.#fill()) throw new Error('Unexpected bytes after the last investigation file');
  }
}

class InvestigationRestore {
  constructor(staging, partCount, digest) {
    this.staging = staging;
    this.partCount = partCount;
    this.digest = digest;
  }

  async *compressed() {
    const hash = createHash('sha256');
    for (let index = 0; index < this.partCount; index++) {
      const handle = await open(
        join(this.staging, String(index)),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        if (!(await handle.stat()).isFile()) throw new Error('Invalid compressed archive part');
        for await (const chunk of handle.createReadStream({ autoClose: false })) {
          hash.update(chunk);
          yield chunk;
        }
      } finally {
        await handle.close();
      }
    }
    if (hash.digest('hex') !== this.digest)
      throw new Error('Compressed investigation digest mismatch');
  }

  async unpack(reader, directory) {
    const manifest = await reader.manifest();
    if (manifest?.version !== 1 || !Array.isArray(manifest.entries))
      throw new Error('Invalid archive manifest');
    const seen = new Set();
    for (const entry of manifest.entries) {
      const { path, bytes, sha256 } = entry;
      if (
        typeof path !== 'string' ||
        !/^(source|inputs|capabilities)\//u.test(path) ||
        path.includes('\\') ||
        path.includes('\0') ||
        path.split('/').some((part) => part === '' || part === '.' || part === '..') ||
        !Number.isSafeInteger(bytes) ||
        bytes < 0 ||
        !/^[a-f0-9]{64}$/u.test(sha256) ||
        seen.has(path)
      ) {
        throw new Error('Invalid or duplicate investigation archive entry');
      }
      seen.add(path);
      const destination = join(directory, path);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      const handle = await open(destination, 'wx', 0o600);
      const hash = createHash('sha256');
      try {
        for await (const chunk of reader.read(bytes)) {
          hash.update(chunk);
          await handle.writeFile(chunk);
        }
        if (hash.digest('hex') !== sha256) throw new Error('Investigation file digest mismatch');
      } finally {
        await handle.close();
      }
    }
    if (!seen.has('inputs/run.json')) throw new Error('Missing investigation run manifest');
    await reader.complete();
  }

  async restore(root) {
    if (!(await lstat(this.staging)).isDirectory())
      throw new Error('Invalid archive staging directory');
    const directory = await mkdtemp(join(root, '.narys-restore-'));
    const output = createGunzip();
    const input = Readable.from(this.compressed());
    const tasks = [pipeline(input, output), this.unpack(new ArchiveReader(output), directory)];
    try {
      await Promise.all(tasks);
      await rename(directory, join(root, 'investigation'));
      await rm(this.staging, { recursive: true, force: true });
    } finally {
      input.destroy();
      output.destroy();
      await Promise.allSettled(tasks);
      await rm(directory, { recursive: true, force: true });
    }
  }
}

try {
  const [encodedRoot, parts, digest] = process.argv.slice(2);
  const root = await realpath(Buffer.from(encodedRoot, 'base64').toString('utf8'));
  await new InvestigationRestore(join(root, '.narys-input'), Number(parts), digest).restore(root);
} catch {
  process.stderr.write('Source investigation archive verification or setup failed.\n');
  process.exitCode = 1;
}
