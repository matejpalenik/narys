import type { Meta, StoryObj } from '@storybook/react-vite';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { ScopeReadNotice } from '@narys/ui/legacy/workspace/projection-canvas/ScopeReadNotice';
import { WorkspaceCanvas } from '@narys/ui/legacy/workspace/projection-canvas/WorkspaceCanvas';
import {
  ScopeReadInterruption,
  type SceneDestination,
} from '@narys/ui/legacy/workspace/projection-canvas/contracts';
import { WorkspaceProjectionProvider } from '@narys/ui/legacy/workspace/projection-canvas/workspace-provider';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { canonicalFixture, canonicalLocation } from './golden/canonical-provider';

const scope = canonicalLocation('service-capabilities', 'Bank account repository');

interface ScopedRecoveryProps {
  readonly initial: 'limited' | 'context-refused';
  readonly canContinue: boolean;
}

function ScopedRecovery({ initial, canContinue }: ScopedRecoveryProps) {
  const [available, setAvailable] = useState(false);
  const [provider] = useState(canonicalFixture);
  const [queryClient] = useState(() => new QueryClient());
  const label =
    initial === 'context-refused'
      ? 'Return to open context'
      : canContinue
        ? 'Continue reading'
        : undefined;

  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
      <div className="p-3">
        <ScopeReadNotice
          scopeLabel="Bank account repository"
          state={available ? 'available' : initial}
          {...(label === undefined
            ? {}
            : { action: { label, disabled: available, run: () => setAvailable(true) } })}
        />
      </div>
      <QueryClientProvider client={queryClient}>
        <WorkspaceCanvas
          initial={scope}
          projectLabel="Bank account repository"
          provider={provider}
        />
      </QueryClientProvider>
    </div>
  );
}

const meta = {
  title: 'Narys/Workspace/Scoped read',
  id: 'narys-workspace-scoped-read',
  component: ScopedRecovery,
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  tags: ['narys-catalog'],
} satisfies Meta<typeof ScopedRecovery>;

export default meta;
type Story = StoryObj<typeof meta>;

async function exerciseRecovery(canvasElement: HTMLElement, label: string) {
  const canvas = within(canvasElement);
  const notice = within(canvas.getByRole('region', { name: 'Scope result' }));
  await waitFor(() =>
    expect(canvasElement.querySelector('.react-flow__viewport')).toBeInTheDocument(),
  );
  const viewport = canvasElement.querySelector('.react-flow__viewport');
  const button = notice.getByRole('button', { name: label });
  button.focus();
  await userEvent.keyboard('{Enter}');
  await expect(notice.getByRole('status')).toHaveTextContent('Open scope available');
  await expect(button).toHaveFocus();
  await expect(canvasElement.querySelector('.react-flow__viewport')).toBe(viewport);
}

export const Limited: Story = {
  args: { initial: 'limited', canContinue: true },
  play: async ({ canvasElement }) => await exerciseRecovery(canvasElement, 'Continue reading'),
};

export const LimitWithoutContinuation: Story = {
  args: { initial: 'limited', canContinue: false },
  play: async ({ canvasElement }) => {
    const notice = within(within(canvasElement).getByRole('region', { name: 'Scope result' }));
    await expect(notice.getByRole('status')).toHaveTextContent('The total is unknown');
    await expect(
      notice.queryByRole('button', { name: 'Continue reading' }),
    ).not.toBeInTheDocument();
  },
};

export const RefusedContext: Story = {
  args: { initial: 'context-refused', canContinue: false },
  play: async ({ canvasElement }) =>
    await exerciseRecovery(canvasElement, 'Return to open context'),
};

/** Supplies two checked prefixes for the shared canvas recovery story. */
class TwoPrefixProvider extends WorkspaceProjectionProvider {
  readonly #wire = new ScopedProjectionWire();
  readonly #largeModuleId = `urn:narys:sir:record:${'d'.repeat(64)}`;
  readonly #smallModuleId = `urn:narys:sir:record:${'e'.repeat(64)}`;
  readonly #indexRequest = this.#wire.request({
    ...scope.request,
    schemaVersion: scopedProjectionVersion,
    mode: 'membership',
    scope: {
      ...scope.request.scope,
      anchor: { kind: 'workspace-index', inventoryId: 'storybook-workspace-index' },
      lens: 'workspace-index',
      perspective: 'implementation',
      policyDigest: scopedPins.policyDigest,
      policyVersion: scopedProjectionVersion,
    },
  });
  readonly #limitedRequest = this.#wire.request({
    ...this.#indexRequest,
    scope: {
      ...this.#indexRequest.scope,
      anchor: { kind: 'record', recordId: this.#largeModuleId },
      lens: 'structure',
    },
  });
  readonly #index = this.#wire.scene({
    schemaVersion: scopedProjectionVersion,
    request: this.#indexRequest,
    scopeId: `scope:${'f'.repeat(64)}`,
    sceneId: `scene:${'f'.repeat(64)}`,
    sourceStatus: 'fixture',
    coverage: [],
    disclosures: [],
    scopeMembers: { kind: 'inline', ids: [this.#smallModuleId, this.#largeModuleId] },
    kind: 'member-list',
    reason: 'requested-membership',
    page: {
      totalKnown: 2,
      entries: [
        { recordId: this.#smallModuleId, label: 'example.ts' },
        { recordId: this.#largeModuleId, label: 'large-module.ts' },
      ].map((entry) => ({
        ...entry,
        recordKind: RecordKinds.SourceModule,
        labelBasis: 'technical-name',
        navigation: [],
      })),
    },
  });
  public readonly indexLocation = {
    label: 'demo/projection-recovery',
    request: this.#indexRequest,
    sceneId: this.#index.sceneId,
  };

  public constructor() {
    super('storybook-fixture');
  }

  public override actions() {
    return [
      {
        label: 'Open large-module.ts structure',
        selection: { kind: 'member' as const, id: this.#largeModuleId },
        destination: { label: 'large-module.ts', request: this.#limitedRequest },
      },
    ];
  }

  public override async load(location: SceneDestination, signal: AbortSignal) {
    signal.throwIfAborted();
    if (location.request.scope.anchor.kind === 'workspace-index') return this.#index;
    if (location.request.schemaVersion !== scopedProjectionVersion)
      throw new Error('Expected the scoped module request.');
    const last = location.request.continuation !== undefined;
    const id = (last ? 'b' : 'a').repeat(64);
    const result = this.#wire.result({
      schemaVersion: this.#limitedRequest.schemaVersion,
      scopeId: `scope:${'c'.repeat(64)}`,
      resultId: `result:${id}`,
      resultHandle: `fixture.${id}`,
      expiresAt: Number.MAX_SAFE_INTEGER,
      kind: 'limited',
      request: this.#limitedRequest,
      entries: Array.from({ length: 16 }, (_, index) => ({
        recordId: `urn:narys:sir:record:${id.slice(0, 62)}${index.toString(16).padStart(2, '0')}`,
        recordKind: RecordKinds.SourceModule,
        label: `Verified member ${(last ? 17 : 1) + index}`,
        labelBasis: 'technical-name',
        navigation: [],
      })),
      reason: 'reader-limit',
      extent: 'unmeasured',
      ...(last ? {} : { continuation: 'fixture.continue' }),
    });
    if (result.kind !== 'limited') throw new Error('Expected the fixture prefix.');
    throw new ScopeReadInterruption('limited', location, result);
  }
}

function ExhaustedContinuationCanvas() {
  const [provider] = useState(() => new TwoPrefixProvider());
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceCanvas
        initial={provider.indexLocation}
        projectLabel={provider.indexLocation.label}
        provider={provider}
      />
    </QueryClientProvider>
  );
}

export const ContinuationExhausted: Story = {
  args: { initial: 'limited', canContinue: true },
  render: () => <ExhaustedContinuationCanvas />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const members = within(await canvas.findByRole('region', { name: 'Scope members' }));
    const opener = members.getByRole('button', { name: 'Open large-module.ts structure' });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    const result = await canvas.findByRole('region', { name: 'Scope result' });
    const notice = within(result);
    const heading = members.getByRole('heading', { name: 'Scope members' });
    const smaller = members.getByRole('button', { name: /^example\.ts/ });
    const checkList = () => {
      const workspace = opener.closest('.projection-workspace');
      if (workspace === null) throw new Error('Expected the workspace root.');
      expect(workspace.scrollWidth).toBe(workspace.clientWidth);
      expect(workspace.scrollLeft).toBe(0);
      expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        result.getBoundingClientRect().bottom,
      );
      const { x, y, width, height } = smaller.getBoundingClientRect();
      expect(smaller.contains(document.elementFromPoint(x + width / 2, y + height / 2))).toBe(true);
    };
    checkList();
    const entries = notice.getByRole('list', { name: 'Verified entries' });
    entries.focus();
    await expect(entries).toHaveFocus();
    expect(entries.scrollHeight).toBeGreaterThan(entries.clientHeight);
    const next = notice.getByRole('button', { name: 'Continue reading' });
    next.focus();
    await userEvent.keyboard('{Enter}');
    await expect(notice.getByRole('status')).toHaveTextContent('Open a smaller scope');
    await expect(
      notice.queryByRole('button', { name: 'Continue reading' }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
    checkList();
  },
};
