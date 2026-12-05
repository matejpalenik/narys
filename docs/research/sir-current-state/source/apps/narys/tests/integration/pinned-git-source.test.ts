import * as childProcess from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PinnedGitSource } from '../../src/feature/architecture/infrastructure/analysis/pinned-git-source';

const transport = vi.hoisted(() => ({ remote: '' }));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  const { promisify } = await import('node:util');
  const run = promisify(actual.execFile);
  return {
    ...actual,
    execFile: Object.assign(actual.execFile.bind(null), {
      [promisify.custom]: (file: string, args: string[], options: { env: NodeJS.ProcessEnv }) =>
        args.includes('https://github.com/example/private.git')
          ? run(
              file,
              [
                '-c',
                'protocol.file.allow=always',
                ...args.map((arg) =>
                  arg === 'https://github.com/example/private.git' ? transport.remote : arg,
                ),
              ],
              { ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: 'file' } },
            )
          : run(file, args, options),
    }),
  };
});

it('matches a real pinned Git tree and refuses untracked, nonregular, and mismatched source reads', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narys-git-integration-'));
  const checkout = join(directory, 'remote');
  const artifactsPath = join(directory, 'artifacts');
  const source = new PinnedGitSource(
    () => Promise.resolve('fixture'),
    new LocalExtractionArtifacts(artifactsPath),
  );
  const git = (...args: string[]) =>
    childProcess.execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: checkout,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    });
  const signal = new AbortController().signal;
  try {
    await mkdir(checkout);
    transport.remote = checkout;
    git('init', '-q', '--initial-branch=main', '--template=');
    await mkdir(join(checkout, 'tools'));
    await writeFile(join(checkout, 'app.ts'), 'export const original = true;\n');
    await writeFile(join(checkout, 'tools/run.py'), '# tool\n', { mode: 0o755 });
    await writeFile(join(checkout, 'package.json'), '{"scripts":{"prepare":"exit 1"}}\n');
    await writeFile(join(checkout, 'image.bin'), new Uint8Array([0x00, 0xff]));
    const regionSource = Buffer.from('above\né\nexport const tail = true;\n');
    await writeFile(join(checkout, 'regions.ts'), regionSource);
    await writeFile(join(checkout, '.gitignore'), 'scratch.txt\n');
    await writeFile(join(checkout, 'scratch.txt'), 'untracked\n');
    await symlink('app.ts', join(checkout, 'link'));
    git('add', '.');
    git('update-index', '--add', '--cacheinfo', '160000,' + '1'.repeat(40) + ',submodule');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'initial',
    );
    const commit = git('rev-parse', 'HEAD').trim();
    await writeFile(join(checkout, 'app.ts'), 'export const original = false;\n');
    git('add', 'app.ts');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit',
      '-qm',
      'advance',
    );
    const run = {
      runId: 'original',
      workspaceId: 'workspace',
      source: {
        branch: 'main',
        commit,
        sourceCodeRepository: {
          id: 'example/private',
          owner: 'example',
          name: 'private',
          url: 'https://github.com/example/private',
        },
      },
    };
    const inventory = await source.inventory(run, signal);
    const entries = await source.readInventory(run, inventory, signal);
    const tree = git('ls-tree', '-r', '-t', '--full-tree', '-z', commit).split('\0').slice(0, -1);
    expect(entries.map(({ mode, objectId, path }) => [mode, objectId, path])).toEqual(
      tree.map((line) => {
        const [header, path] = line.split('\t');
        const [mode, , objectId] = header?.split(' ') ?? [];
        return [mode, objectId, path];
      }),
    );
    expect(
      Buffer.from(
        (await source.readFile({
          run,
          inventory,
          path: { kind: 'text', value: 'app.ts' },
          signal,
        })) ?? [],
      ).toString(),
    ).toBe('export const original = true;\n');
    const first = await source.readFileWindow({
      run,
      inventory,
      path: { kind: 'text', value: 'regions.ts' },
      signal,
      startByte: 0,
      maximumBytes: 7,
    });
    expect(first).toMatchObject({ bytes: regionSource.subarray(0, 6), endByte: 6, hasMore: true });
    const second = await source.readFileWindow({
      run,
      inventory,
      path: { kind: 'text', value: 'regions.ts' },
      signal,
      startByte: 6,
      maximumBytes: 100,
    });
    expect(second).toMatchObject({
      bytes: regionSource.subarray(6),
      fileSha256: first?.fileSha256,
      endByte: regionSource.length,
      hasMore: false,
    });
    expect(
      await source.readFile({ run, inventory, path: { kind: 'text', value: 'image.bin' }, signal }),
    ).toEqual(Buffer.from([0x00, 0xff]));
    for (const path of ['link', 'submodule', 'scratch.txt', 'tools']) {
      expect(
        await source.readFile({ run, inventory, path: { kind: 'text', value: path }, signal }),
      ).toBeUndefined();
    }
    await expect(
      source.readInventory({ ...run, runId: 'different-run' }, inventory, signal),
    ).rejects.toThrow('accepted revision');
    await writeFile(join(artifactsPath, inventory), '{}');
    await expect(source.readInventory(run, inventory, signal)).rejects.toThrow(
      'Artifact content changed',
    );
  } finally {
    await source.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('retains the exact bytes of non-UTF-8 Git paths alongside literal percent escapes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narys-git-byte-paths-'));
  const checkout = join(directory, 'remote');
  const source = new PinnedGitSource(
    () => Promise.resolve('fixture'),
    new LocalExtractionArtifacts(join(directory, 'artifacts')),
  );
  try {
    await mkdir(checkout);
    transport.remote = checkout;
    const git = (args: string[], input?: string | Buffer) =>
      childProcess.execFileSync('git', args, { cwd: checkout, input }).toString().trim();
    git(['init', '-q', '--bare', '--template=']);
    const byteBlob = git(['hash-object', '-w', '--stdin'], 'from original bytes');
    const textBlob = git(['hash-object', '-w', '--stdin'], 'from literal percent');
    const raw = Buffer.concat([Buffer.from('legacy-'), Buffer.of(0xff), Buffer.from('.txt')]);
    const tree = git(
      ['mktree', '-z'],
      Buffer.concat([
        Buffer.from('100644 blob ' + byteBlob + '\t'),
        raw,
        Buffer.of(0),
        Buffer.from('100644 blob ' + textBlob + '\tlegacy-%FF.txt\0'),
      ]),
    );
    const commit = git([
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      'commit-tree',
      tree,
      '-m',
      'fixture',
    ]);
    const run = {
      runId: 'bytes',
      workspaceId: 'workspace',
      source: {
        branch: 'main',
        commit,
        sourceCodeRepository: {
          id: 'example/private',
          owner: 'example',
          name: 'private',
          url: 'https://github.com/example/private',
        },
      },
    };
    const signal = new AbortController().signal;
    const inventory = await source.inventory(run, signal);
    const entries = await source.readInventory(run, inventory, signal);
    expect(entries).toEqual(
      expect.arrayContaining([
        { path: 'legacy-%FF.txt', mode: '100644', objectId: byteBlob },
        { path: 'legacy-%25FF.txt', mode: '100644', objectId: textBlob },
      ]),
    );
    expect(
      await source.readFile({
        run,
        inventory,
        path: { kind: 'inventory', value: 'legacy-%FF.txt' },
        signal,
      }),
    ).toEqual(Buffer.from('from original bytes'));
    expect(
      await source.readFile({
        run,
        inventory,
        path: { kind: 'text', value: 'legacy-%FF.txt' },
        signal,
      }),
    ).toEqual(Buffer.from('from literal percent'));
  } finally {
    await source.close();
    await rm(directory, { recursive: true, force: true });
  }
});
