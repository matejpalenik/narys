import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  ArchitectureOverview,
  type OverviewPage,
  type OverviewScope,
} from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  type StructureReadControl,
  type StructureReadResource,
} from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { z } from 'zod';

const address = z.strictObject({
  index: z
    .string()
    .regex(/^(0|[1-9][0-9]*)$/)
    .transform(Number),
  snapshot: z
    .string()
    .regex(/^urn:narys:sir:snapshot:[a-f0-9]{64}$/)
    .optional(),
  cursor: z.string().max(180).optional(),
  scope: z.enum([
    'overview',
    'modules',
    'structure',
    'references',
    'participants',
    'dependencies',
    'capabilities',
    'implementations',
  ]),
  anchor: z
    .string()
    .regex(/^urn:narys:sir:record:[a-f0-9]{64}$/)
    .optional(),
});

// Reuse the index for a pinned, local preview. Each concurrent read has its own budget.
class RequestControl implements StructureReadControl {
  readonly #storage = new AsyncLocalStorage<StructureReadBudget>();
  get #current() {
    const budget = this.#storage.getStore();
    if (!budget) throw Error('Missing read scope');
    return budget;
  }
  public get signal() {
    return this.#current.signal;
  }
  public get deadlineAtMs() {
    return this.#current.deadlineAtMs;
  }
  public remaining(key: StructureReadResource) {
    return this.#current.remaining(key);
  }
  public charge(key: StructureReadResource, amount: number) {
    this.#current.charge(key, amount);
  }
  public run<T>(budget: StructureReadBudget, read: () => Promise<T>) {
    return this.#storage.run(budget, read);
  }
}

// Operator-selected exports only. The catalog has no credentials, publication or Git transport.
export class CatalogOverview {
  readonly #files: readonly string[];
  readonly #control = new RequestControl();
  readonly #secret = randomBytes(32).toString('hex');
  readonly #schema = new SirSnapshotSchema();
  #active?: { index: number; reader: InMemoryStructureFacts };
  #opening?: Promise<void>;
  public constructor(files: readonly string[]) {
    this.#files = files;
  }

  async #open(path: string) {
    const checked = this.#schema.decode(await readFile(path, 'utf8'));
    const snapshot = SirDraft.reconstruct(checked).candidate();
    return new InMemoryStructureFacts(snapshot, this.#control);
  }

  public async page(url: URL, signal: AbortSignal): Promise<OverviewPage | undefined> {
    if (url.searchParams.size !== new Set(url.searchParams.keys()).size) return;
    const decoded = address.safeParse(Object.fromEntries(url.searchParams));
    if (!decoded.success) return;
    const { index, scope, anchor, snapshot, cursor } = decoded.data;
    const file = this.#files[index];
    if (!file || (!snapshot && (cursor || scope !== 'overview'))) return;
    // A rapid change of selection must not start a batch of concurrent full export decodes.
    while (this.#active?.index !== index) {
      signal.throwIfAborted();
      this.#opening ??= this.#open(file)
        .then((reader) => {
          this.#active = { index, reader };
        })
        .finally(() => {
          this.#opening = undefined;
        });
      await this.#opening;
    }
    const reader = this.#active.reader;
    const { snapshotId } = reader.snapshot;
    if (signal.aborted || (snapshot && snapshot !== snapshotId)) return;
    let selection: OverviewScope;
    if (scope === 'overview' || scope === 'modules') {
      if (anchor) return;
      selection = { kind: scope };
    } else {
      if (!anchor) return;
      selection = { kind: scope, anchorId: CanonicalIdentity.decodeRecordId(anchor) };
    }
    const budget = new StructureReadBudget(
      { statements: 250, rows: 10000, bytes: 6000000, items: 24000, timeoutMs: 5000 },
      signal,
    );
    const result = await this.#control.run(budget, () =>
      ArchitectureOverview.read(
        reader,
        {
          snapshotId,
          context: { kind: 'contextless' },
          scope: selection,
          limit: scope === 'modules' || scope === 'overview' || scope === 'structure' ? 9 : 4,
          ...(cursor !== undefined && { cursor }),
        },
        budget,
        { workspaceId: String(index), cursorSecret: this.#secret },
      ),
    );
    return result.kind === 'ready' ? result.value : undefined;
  }
}
