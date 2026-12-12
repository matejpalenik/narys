import type { Mock } from 'vitest';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import OpenAI from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RepositoryAnalysisPolicyKind } from '../../src/feature/architecture/infrastructure/analysis/repository-analysis-policy';
import { SemanticInvestigationPackage } from '../../src/feature/architecture/infrastructure/analysis/semantic-investigation-package';
import { ManagedSemanticSession } from '../../src/feature/semantic-model/infrastructure/inference/managed-semantic-session';
import { SemanticInvestigationArchive } from '../../src/feature/semantic-model/infrastructure/inference/semantic-investigation-archive';

const state = {
  id: 'sess_test',
  status: 'idle',
  agent: { model: 'codex-test', multi_agent: { enabled: false } },
  environment: { id: 'env_test', type: 'openai_hosted', network: { access: 'disabled' } },
  spend_control: { limit: 100, consumed: null },
  vault_ids: [],
};

class ManagedSessionFixture {
  private constructor() {}

  public static page(
    this: void,
    data: unknown[],
  ): { readonly object: string; readonly data: readonly unknown[]; readonly has_more: boolean } {
    return { object: 'list', data, has_more: false };
  }

  public static async sourceFirstInput(
    this: void,
    bytes: Uint8Array,
  ): Promise<
    Extract<Awaited<ReturnType<typeof SemanticInvestigationPackage.prepare>>, { kind: 'ready' }> & {
      readonly authorize: Mock<() => Promise<void>>;
    }
  > {
    const run = {
      runId: 'offline/managed',
      workspaceId: 'offline',
      source: {
        branch: 'main',
        commit: 'a'.repeat(40),
        sourceCodeRepository: {
          id: '1',
          owner: 'demo',
          name: 'queue',
          url: 'https://example.test/queue',
        },
      },
    };
    const result = await SemanticInvestigationPackage.prepare({
      run,
      policy: {
        kind: RepositoryAnalysisPolicyKind.Repository,
        configurationBlob: null,
        ignoreBlob: null,
        ignores: () => false,
      },
      entries: [
        {
          path: 'program.ts',
          mode: '100644',
          objectId: createHash('sha1')
            .update(`blob ${bytes.byteLength}\0`)
            .update(bytes)
            .digest('hex'),
        },
      ],
      trusted: {
        federationSha256: 'a'.repeat(64),
        investigableModules: ['software'],
        ontologyNotes: new Map(),
        skill: new Map([['SKILL.md', Buffer.from('Investigate source and write findings')]]),
      },
      read: () => Promise.resolve(bytes),
    });
    if (result.kind !== 'ready') throw new Error('Expected source-only package');
    return { ...result, authorize: vi.fn(() => Promise.resolve()) };
  }
}

const sessionRequest = z.object({
  metadata: z.record(z.string(), z.string()),
  input: z.string().optional(),
  environment: z.object({
    network: z.object({ access: z.string() }),
    files: z.array(z.object({ file_id: z.string(), path: z.string() })),
    setup_commands: z.array(z.object({ command: z.string() })).optional(),
  }),
});

class SourceFirstProvider {
  creation?: z.output<typeof sessionRequest>;
  creates = 0;
  turnPosts = 0;
  loseCreateResponse = false;
  loseTurnResponse = false;
  artifactEnvironment = 'env_test';
  archiveFiles = new Map<string, Uint8Array>();
  outputs = new Map<string, Uint8Array>([
    ['semantic-findings.json', Buffer.from(' '.repeat(610_000))],
  ]);
  private readonly uploads = new Map<string, Uint8Array>();
  private turn = false;

  readonly api = new OpenAI({
    apiKey: 'offline-only',
    maxRetries: 0,
    fetch: async (target, options) => {
      const request = new Request(target, options);
      const { pathname } = new URL(request.url);
      const active = this.creation && { ...state, metadata: this.creation.metadata };
      if (pathname === '/v1/files') {
        const file = (await request.formData()).get('file');
        if (!(file instanceof File)) throw new Error('Expected file upload');
        const id = `file_${this.uploads.size}`;
        this.uploads.set(id, new Uint8Array(await file.arrayBuffer()));
        return Response.json({ id, bytes: file.size });
      }
      if (pathname === '/v1/agents/sessions') {
        if (request.method === 'GET')
          return Response.json(ManagedSessionFixture.page(active ? [active] : []));
        this.creates++;
        this.creation = sessionRequest.parse(await request.json());
        for (const attachment of this.creation.environment.files)
          this.stage(attachment.path, attachment.file_id);
        this.turn = this.creation.input !== undefined;
        if (this.loseCreateResponse) return this.lostResponse();
        return Response.json({ ...state, metadata: this.creation.metadata });
      }
      if (pathname.endsWith('/sessions/sess_test')) return Response.json(active);
      if (pathname.endsWith('/environments/env_test'))
        return Response.json({ id: 'env_test', type: 'openai_hosted', status: 'connected' });
      if (pathname.endsWith('/environments/env_test/files')) {
        if (request.method === 'GET') {
          return Response.json(
            ManagedSessionFixture.page(
              [...this.archiveFiles].map(([path, bytes]) => ({
                path,
                environment_id: 'env_test',
                size_bytes: bytes.byteLength,
              })),
            ),
          );
        }
        const attachment = z
          .object({ file_id: z.string(), path: z.string() })
          .parse(await request.json());
        return Response.json({
          path: attachment.path,
          environment_id: 'env_test',
          size_bytes: this.stage(attachment.path, attachment.file_id),
        });
      }
      if (pathname.endsWith('/turns'))
        return Response.json(
          ManagedSessionFixture.page(
            this.turn
              ? [
                  {
                    id: 'turn_test',
                    session_id: state.id,
                    subagent_id: null,
                    status: 'completed',
                    usage: null,
                  },
                ]
              : [],
          ),
        );
      if (pathname.endsWith('/events')) {
        this.turnPosts++;
        this.turn = true;
        if (this.loseTurnResponse) return this.lostResponse();
        return new Response(null, { status: 202 });
      }
      if (pathname.endsWith('/artifacts')) {
        return Response.json(
          ManagedSessionFixture.page(
            [...this.outputs].map(([path, content]) => ({
              id: Buffer.from(path).toString('base64url'),
              path: `/workspace/outputs/${path}`,
              size_bytes: content.byteLength,
              session_id: state.id,
              environment_id: this.artifactEnvironment,
              turn_id: 'turn_test',
            })),
          ),
        );
      }
      if (pathname.endsWith('/content')) {
        const artifact = pathname.split('/').at(-2);
        const content =
          artifact && this.outputs.get(Buffer.from(artifact, 'base64url').toString('utf8'));
        if (content) return new Response(new Uint8Array(content));
      }
      throw new Error(`Unexpected request ${pathname}`);
    },
  });

  private stage(path: string, file: string): number {
    const bytes = this.uploads.get(file);
    if (bytes === undefined) throw new Error('Unknown provider file');
    this.archiveFiles.set(path, bytes);
    return bytes.length;
  }

  private lostResponse(): Response {
    return Response.json(
      {
        error: {
          code: 'internal_error',
          type: 'server_error',
          message: 'do not retain this raw message',
        },
      },
      {
        status: 500,
        headers: { 'x-request-id': 'req_offline' },
      },
    );
  }
}

describe('source-first managed semantic discovery', () => {
  const config = { model: 'codex-test', spendLimitCents: 100 };
  const signal = new AbortController().signal;

  it('submits the source-first package and verifies the returned artifact context', async () => {
    const provider = new SourceFirstProvider();
    const adapter = new ManagedSemanticSession(provider.api, config);
    const input = await ManagedSessionFixture.sourceFirstInput(Buffer.from('x'.repeat(501_234)));
    const receipt = await adapter.start(input, signal);
    expect(await adapter.start(input, signal)).toEqual(receipt);
    expect(provider.creates).toBe(1);
    expect(provider.creation?.environment.network.access).toBe('disabled');
    expect(provider.creation?.environment.setup_commands).toHaveLength(1);
    expect(provider.creation?.input).toContain('semantic-findings.json');
    const root = await mkdtemp(join(tmpdir(), 'semantic-provider-test-'));
    try {
      for (const [path, content] of provider.archiveFiles) {
        const destination = join(root, relative('/workspace', path));
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, content);
      }
      const command = provider.creation?.environment.setup_commands?.[0]?.command;
      if (command === undefined) throw new Error('Expected the trusted setup command');
      await shell('sh', [
        '-c',
        command.replace(
          Buffer.from('/workspace').toString('base64'),
          Buffer.from(root).toString('base64'),
        ),
      ]);
      const unpacked = join(root, 'investigation');
      const staged = (await readdir(unpacked, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => relative(unpacked, join(entry.parentPath, entry.name)))
        .sort();
      expect(staged).toEqual([...input.files.keys()].sort());
      for (const path of staged) {
        const expected = input.files.get(path);
        if (expected === undefined) throw new Error('Unexpected staged path');
        expect((await readFile(join(unpacked, path))).equals(expected)).toBe(true);
      }
    } finally {
      await rm(root, { force: true, recursive: true });
    }
    const outcome = await adapter.observe(receipt, input.authorize, signal);
    expect(outcome.kind).toBe('completed');
    if (outcome.kind !== 'completed') throw new Error('Expected completed findings');
    expect(outcome.findings.byteLength).toBe(610_000);
    expect(createHash('sha256').update(outcome.findings).digest('hex')).toBe(
      createHash('sha256').update(' '.repeat(610_000)).digest('hex'),
    );
    provider.artifactEnvironment = 'env_different';
    await expect(adapter.observe(receipt, input.authorize, signal)).rejects.toMatchObject({
      diagnostic: { operation: 'artifact-retrieval' },
    });
  });

  it('requires every verified fragment of a split findings artifact', async () => {
    const provider = new SourceFirstProvider();
    const adapter = new ManagedSemanticSession(provider.api, config);
    const input = await ManagedSessionFixture.sourceFirstInput(Buffer.from('work()'));
    const receipt = await adapter.start(input, signal);
    const findings = Buffer.from(JSON.stringify({ complete: 'text'.repeat(200_000) }));
    const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
    const compressed = gzipSync(findings);
    const split = Math.trunc(compressed.length / 2);
    const parts = [compressed.subarray(0, split), compressed.subarray(split)];
    provider.outputs = new Map([
      ...parts.map((bytes, index): [string, Buffer] => [`semantic-findings.parts/${index}`, bytes]),
      [
        'semantic-findings.manifest.json',
        Buffer.from(
          JSON.stringify({
            version: 1,
            bytes: findings.length,
            sha256: sha256(findings),
            parts: parts.map((bytes) => ({ bytes: bytes.length, sha256: sha256(bytes) })),
          }),
        ),
      ],
    ]);
    const outcome = await adapter.observe(receipt, input.authorize, signal);
    if (outcome.kind !== 'completed') throw new Error('Expected decoded complete output');
    expect(sha256(outcome.findings)).toBe(sha256(findings));
    provider.outputs.delete('semantic-findings.parts/1');
    await expect(adapter.observe(receipt, input.authorize, signal)).rejects.toMatchObject({
      diagnostic: { operation: 'artifact-retrieval', code: 'incomplete-findings-artifact' },
    });
  });

  it('recovers a lost session acknowledgement without creating another paid session', async () => {
    const provider = new SourceFirstProvider();
    provider.loseCreateResponse = true;
    const adapter = new ManagedSemanticSession(provider.api, config);
    const input = await ManagedSessionFixture.sourceFirstInput(Buffer.from('work()'));
    const record = vi.fn<(fingerprint: string) => void>();
    await expect(
      adapter.start({ ...input, rememberSubmission: record }, signal),
    ).rejects.toMatchObject({
      diagnostic: {
        operation: 'session-creation',
        certainty: 'uncertain',
        status: 500,
        code: 'internal_error',
        requestId: 'req_offline',
      },
    });
    const fingerprint = record.mock.lastCall?.[0];
    if (!fingerprint) throw new Error('Expected durable submission intent');
    expect(await adapter.start({ ...input, recoverSubmission: fingerprint }, signal)).toMatchObject(
      { sessionId: state.id, fingerprint },
    );
    expect(provider.creates).toBe(1);
  });

  it('adds overflow parts to the same session and reconciles a lost turn acknowledgement', async () => {
    const provider = new SourceFirstProvider();
    provider.loseTurnResponse = true;
    const adapter = new ManagedSemanticSession(provider.api, config, {
      attachmentBytes: 120_000,
      initialAttachments: 1,
    });
    const input = await ManagedSessionFixture.sourceFirstInput(randomBytes(501_234));
    const receipt = await adapter.start(input, signal);
    expect(receipt.stageBeforeTurn).toBe(true);
    expect(provider.creation?.input).toBeUndefined();
    expect(provider.archiveFiles.size).toBe(1);
    await expect(adapter.stage(receipt, input, signal)).rejects.toMatchObject({
      diagnostic: { operation: 'turn-submission', certainty: 'uncertain' },
    });
    expect(provider.archiveFiles.size).toBeGreaterThan(1);
    expect(await adapter.stage(receipt, input, signal)).toBe('submitted');
    expect(provider.turnPosts).toBe(1);
    expect(provider.creates).toBe(1);
  });
});

const shell = promisify(execFile);

describe('source-only investigation archive', () => {
  it('reconstructs the exact files from ordered gzip parts with a stable digest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'semantic-restore-test-'));
    const signal = new AbortController().signal;
    const large = randomBytes(501_234);
    const files = new Map([
      ['source/dir/💡 file.ts', large],
      ['inputs/run.json', Buffer.from('{"runId":"test"}')],
      ['capabilities/skills/extract-semantic-model/SKILL.md', Buffer.from('Trusted instructions')],
    ]);
    const first = await SemanticInvestigationArchive.create(files, 130_000, signal);
    const second = await SemanticInvestigationArchive.create(
      new Map([...files].reverse()),
      130_000,
      signal,
    );
    try {
      expect(second.digest).toBe(first.digest);
      expect(first.parts.length).toBeGreaterThan(1);
      await mkdir(join(root, '.narys-input'));
      for (const part of first.parts) {
        expect(part.bytes).toBeLessThanOrEqual(130_000);
        const bytes: Buffer[] = [];
        for await (const chunk of first.open(part)) {
          if (!Buffer.isBuffer(chunk)) throw new TypeError('Expected binary archive chunk');
          bytes.push(chunk);
        }
        await writeFile(join(root, part.relativePath), Buffer.concat(bytes));
      }
      await shell('sh', ['-c', await first.restoreCommand(root)]);
      for (const [path, content] of files) {
        expect(await readFile(join(root, 'investigation', path))).toEqual(content);
      }
    } finally {
      await Promise.all([
        first.dispose(),
        second.dispose(),
        rm(root, { force: true, recursive: true }),
      ]);
    }
  });

  it.each(['missing-part', 'corrupt-part', 'symlink-part', 'invalid-entry', 'duplicate-entry'])(
    'leaves the investigation unpublished with %s',
    async (problem) => {
      const root = await mkdtemp(join(tmpdir(), 'semantic-reject-test-'));
      const contents = Buffer.from('some source');
      const entry = {
        path: problem === 'invalid-entry' ? 'source/../outside.ts' : 'source/work.ts',
        bytes: contents.length,
        sha256: createHash('sha256').update(contents).digest('hex'),
      };
      const entries = problem === 'duplicate-entry' ? [entry, entry] : [entry];
      const compressed = gzipSync(
        Buffer.concat([
          Buffer.from(`${JSON.stringify({ version: 1, entries })}\n`),
          ...entries.map(() => contents),
        ]),
      );
      const digest = createHash('sha256').update(compressed).digest('hex');
      const part = join(root, '.narys-input', '0');
      try {
        await mkdir(join(root, '.narys-input'));
        if (problem === 'symlink-part') {
          await writeFile(join(root, 'other.gz'), compressed);
          await symlink(join(root, 'other.gz'), part);
        } else if (problem !== 'missing-part') {
          await writeFile(part, problem === 'corrupt-part' ? gzipSync('wrong bytes') : compressed);
        }
        const command = await SemanticInvestigationArchive.restoreCommand({
          root,
          digest,
          parts: 1,
        });
        await expect(shell('sh', ['-c', command])).rejects.toThrow();
        await expect(
          readFile(join(root, 'investigation', 'source', 'work.ts')),
        ).rejects.toMatchObject({ code: 'ENOENT' });
        await expect(readFile(join(root, 'outside.ts'))).rejects.toMatchObject({ code: 'ENOENT' });
      } finally {
        await rm(root, { force: true, recursive: true });
      }
    },
  );
});
