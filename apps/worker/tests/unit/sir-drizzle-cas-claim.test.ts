import type { WorkHandoffProof } from '../../src/feature/semantic-model/domain/workflow-evidence-policy';
import { describe, expect, it } from 'vitest';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptSqlHandoffs } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';

const origin = { repository: 'fixture:conditional-claim', revision: 'fixed' };
const schema = `import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { randomUUID } from 'node:crypto';
export const requests = sqliteTable('request_queue', {
  id: text('request_id').primaryKey().$defaultFn(() => randomUUID()),
  account: text('account_id').notNull(), revision: text('revision').notNull(),
  state: text('state').notNull(), due: integer('eligible_at').notNull(),
  token: text('lease_token'), until: integer('lease_until'), createdAt: integer('created_at').notNull(),
});`;
const writer = `import { requests } from './schema.js';
export class Submitter {
  constructor(private readonly db) {}
  schedule(account, revision, now) {
    return this.db.transaction((tx) => {
      tx.insert(requests).values({ account, revision, state: 'ready', due: now, createdAt: now }).run();
    }, { behavior: 'immediate' });
  }
}`;
const readiness = `or(
        and(or(eq(requests.state, 'ready'), eq(requests.state, 'retry')), lte(requests.due, now)),
        and(eq(requests.state, 'active'), lte(requests.until, now)),
      )`;
const store = `import { and, asc, eq, lte, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { requests } from './schema.js';
const LEASE = 100;
export class Store {
  constructor(private readonly db) {}
  claim(now, account) {
    return this.db.transaction((tx) => {
      const eligible = ${readiness};
      const selected = tx.select().from(requests)
        .where(account === undefined ? eligible : and(eq(requests.account, account), eligible))
        .orderBy(asc(requests.createdAt)).limit(1).get();
      if (selected === undefined) return undefined;
      const token = randomUUID();
      const saved = tx.update(requests).set({ state: 'active', token, until: now + LEASE })
        .where(and(eq(requests.id, selected.id),
          ...(account === undefined ? [] : [eq(requests.account, account)]),
          ${readiness},
        )).run();
      if (saved.changes !== 1) return undefined;
      return { id: selected.id, account: selected.account, revision: selected.revision, token };
    });
  }
}`;
const worker = `export class Worker {
  constructor(private readonly deps: { jobs: Jobs; handler: Handler }) {}
  run(now, account) {
    const lease = this.deps.jobs.claim(now, account);
    if (lease === undefined) return false;
    this.deps.handler.perform(lease);
    return true;
  }
}`;
const runtime = `import { Store } from './store.js';
import { Worker } from './worker.js';
export function tick(db, handler, now, account) {
  const jobs = new Store(db);
  const worker = new Worker({ jobs, handler });
  return worker.run(now, account);
}`;

class CasClaimFixture {
  private constructor() {}

  public static proof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const source = new Map(
      Object.entries({
        'schema.ts': schema,
        'writer.ts': writer,
        'store.ts': store,
        'worker.ts': worker,
        'runtime.ts': runtime,
        ...overrides,
      }).map(([path, text]) => [path, Buffer.from(text)]),
    );
    const reader = { read: (_origin: typeof origin, path: string) => source.get(path) };
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), reader);
    const file = (path: string) =>
      pinned.locate(origin, path, {
        startLine: 1,
        endLine: (source.get(path)?.toString() ?? '').split('\n').length,
      });
    return new TypeScriptSqlHandoffs(origin, reader).handoff({
      write: file('writer.ts'),
      claim: file('store.ts'),
      dispatch: file('runtime.ts'),
      mediator: file('schema.ts'),
      consumer: file('worker.ts'),
    });
  }
}

describe('SQLite compare-and-swap work claims', () => {
  it('proves a guarded dispatch of the same eligible row with a new lease', () => {
    expect(CasClaimFixture.proof()).toMatchObject({
      resource: 'request_queue',
      keys: ['account_id', 'request_id', 'revision'],
    });
  });

  it.each([
    [
      'a different row',
      { 'store.ts': store.replace('requests.id, selected.id', 'requests.id, selected.account') },
    ],
    [
      'an update without the due predicate',
      {
        'store.ts': store.replace(
          `${readiness},\n        )`,
          "eq(requests.state, 'ready'),\n        )",
        ),
      },
    ],
    [
      'an update without the same scope filter',
      {
        'store.ts': store.replace(
          '[eq(requests.account, account)]',
          '[eq(requests.account, selected.account)]',
        ),
      },
    ],
    [
      'a failed update returned as a successful lease',
      { 'store.ts': store.replace('saved.changes !== 1', 'saved.changes === 1') },
    ],
    [
      'the wrong revision in the returned lease',
      { 'store.ts': store.replace('revision: selected.revision', 'revision: selected.account') },
    ],
    [
      'a lease without a future expiration',
      { 'store.ts': store.replace('now + LEASE', 'now - LEASE') },
    ],
    [
      'the constructed store replaced before dispatch',
      {
        'runtime.ts': runtime.replace(
          'const jobs = new Store(db);',
          'let jobs = new Store(db); jobs = other;',
        ),
      },
    ],
    [
      'an extra selection clause that can prevent every claim',
      { 'store.ts': store.replace(', eligible))', ', eligible, eq(requests.state, false)))') },
    ],
    [
      'an ordering expression that may change the claim inputs',
      { 'store.ts': store.replace('asc(requests.createdAt)', 'changeScope()') },
    ],
    [
      'a sibling declaration that replaces the selected work pin',
      {
        'store.ts': store.replace(
          '.limit(1).get();',
          ".limit(1).get(), replaced = (selected.revision = 'another-revision');",
        ),
      },
    ],
    [
      'a sibling declaration that replaces the requested scope',
      {
        'store.ts': store.replace(
          `const eligible = ${readiness};`,
          `const eligible = ${readiness}, replaced = (account = 'another-account');`,
        ),
      },
    ],
    [
      'an update argument that may mutate the checked revision',
      { 'store.ts': store.replace(').run();', ').run(replaceRevision(selected));') },
    ],
    [
      'a missing-row guard that may replace the revision when the row exists',
      {
        'store.ts': store.replace(
          'if (selected === undefined)',
          'if (selected === undefined || replaceRevision(selected))',
        ),
      },
    ],
    [
      'a correlation argument that may mutate the checked revision',
      {
        'store.ts': store.replace(
          'eq(requests.id, selected.id)',
          'eq(requests.id, selected.id, replaceRevision(selected))',
        ),
      },
    ],
    [
      'a returned value that may mutate the checked revision',
      {
        'store.ts': store.replace(
          'return { id:',
          'return { changed: replaceRevision(selected), id:',
        ),
      },
    ],
    [
      'dispatch discards the lease',
      { 'worker.ts': worker.replace('perform(lease)', 'perform(now)') },
    ],
  ] as const)('withholds %s', (_description, overrides) => {
    expect(CasClaimFixture.proof(overrides)).toBeUndefined();
  });
});
