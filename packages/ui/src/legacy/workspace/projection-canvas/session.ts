'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Viewport, XYPosition } from '@xyflow/react';
import { scopedProjectionVersion } from '@narys/projection/scoped-model';
import {
  canonicalId,
  readScene,
  sameBinding,
  selectionExists,
  ScopeReadInterruption,
  type ProjectionProvider,
  type ProjectionScene,
  type SceneAction,
  type SceneDestination,
  type SceneLocation,
  type Selection,
} from './contracts';
import { toReactFlow } from './react-flow-adapter';

interface Frame {
  readonly location: SceneLocation;
  readonly scene: ProjectionScene;
  readonly graph: ReturnType<typeof toReactFlow> | null;
  readonly selection: Selection | null;
  readonly section: string;
  readonly viewport: Viewport | null;
  readonly offsets: Readonly<Record<string, XYPosition>>;
}

type Intent =
  | { kind: 'open'; action: SceneAction }
  | { kind: 'continue'; destination: SceneDestination }
  | { kind: 'back' | 'forward' | 'initial' };
interface State {
  readonly current: Frame | null;
  readonly previous: readonly Frame[];
  readonly next: readonly Frame[];
  readonly pending: boolean;
  readonly error: string | null;
  readonly recovery: { readonly problem: ScopeReadInterruption; readonly resolved: boolean } | null;
  readonly revision: number;
}

const initialState: State = {
  current: null,
  previous: [],
  next: [],
  error: null,
  recovery: null,
  pending: true,
  revision: 0,
};

class FrameSelection {
  private constructor() {}

  public static retainSelection(
    this: void,
    previous: Frame,
    scene: ProjectionScene,
  ): Selection | null {
    const selected = previous.selection;
    if (!selected || !sameBinding(previous.scene.request.scope, scene.request.scope)) return null;
    if (selectionExists(scene, selected)) return selected;
    if (selected.kind !== 'node' || previous.scene.kind !== 'graph' || scene.kind !== 'graph')
      return null;
    const from = previous.scene.nodes.find(({ id }) => id === selected.id);
    if (!from) return null;
    const match = scene.nodes.find(
      (node) => node.identity === from.identity && canonicalId(node) === canonicalId(from),
    );
    return match ? { kind: 'node', id: match.id } : null;
  }

  public static inspectRecord(this: void, scene: ProjectionScene, recordId: string): Selection {
    if (
      scene.kind === 'member-list' &&
      scene.page.entries.some((entry) => entry.recordId === recordId)
    )
      return { kind: 'member', id: recordId };
    if (scene.kind === 'graph') {
      const matches = scene.nodes.filter(
        (node) => node.identity === 'primary' && node.primaryId === recordId,
      );
      if (matches.length === 1 && matches[0] !== undefined)
        return { kind: 'node', id: matches[0].id };
    }
    throw new Error('The receiving operation is unavailable in this view.');
  }
}

export function useProjectionSession(provider: ProjectionProvider, initial: SceneLocation) {
  const [state, setState] = useState(initialState);
  const stateRef = useRef(state);
  const viewport = useRef<Viewport | null>(null);
  const offsets = useRef<Readonly<Record<string, XYPosition>>>({});
  const active = useRef<AbortController | null>(null);
  const last = useRef<Intent>({ kind: 'initial' });
  const commit = useCallback((next: State) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const run = useCallback(
    async (intent: Intent) => {
      const before = stateRef.current;
      const restored =
        intent.kind === 'back'
          ? before.previous.at(-1)
          : intent.kind === 'forward'
            ? before.next[0]
            : undefined;
      const destination =
        intent.kind === 'open'
          ? intent.action.destination
          : intent.kind === 'continue'
            ? intent.destination
            : intent.kind === 'initial'
              ? initial
              : restored?.location;
      if (!destination) return;
      const location =
        initial.comparison === undefined
          ? destination
          : { ...destination, comparison: initial.comparison };
      if (
        before.current &&
        before.current.scene.request.scope.snapshotId !== location.request.scope.snapshotId
      ) {
        commit({
          ...before,
          pending: false,
          error: 'The destination belongs to another snapshot.',
          recovery: null,
        });
        return;
      }

      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      last.current = intent;
      const recovery = intent.kind === 'continue' ? before.recovery : null;
      commit({ ...before, pending: true, error: null, recovery });
      try {
        const response = await provider.load(location, controller.signal);
        if (active.current !== controller || controller.signal.aborted) return;
        const scene = readScene(response, location);
        const graph = scene.kind === 'graph' ? toReactFlow(scene) : null;
        const latest = stateRef.current;
        const inline = intent.kind === 'open' && intent.action.treatment === 'inline';
        const leaving = latest.current && {
          ...latest.current,
          viewport: viewport.current,
          offsets: offsets.current,
        };
        const recordId = intent.kind === 'open' ? intent.action.inspectRecordId : undefined;
        const selection =
          restored?.selection ??
          (recordId !== undefined
            ? FrameSelection.inspectRecord(scene, recordId)
            : intent.kind === 'open' && intent.action.treatment && leaving
              ? FrameSelection.retainSelection(leaving, scene)
              : null);
        const frame: Frame = {
          location: {
            ...location,
            label:
              inline && scene.schemaVersion === scopedProjectionVersion
                ? (leaving?.location.label ?? location.label)
                : location.label,
            sceneId: scene.sceneId,
          },
          scene,
          graph,
          selection: selection && selectionExists(scene, selection) ? selection : null,
          section:
            restored?.section ??
            (inline && selection ? (leaving?.section ?? 'overview') : 'overview'),
          viewport: restored?.viewport ?? (inline ? viewport.current : null),
          offsets: restored?.offsets ?? (inline ? offsets.current : {}),
        };
        viewport.current = frame.viewport;
        offsets.current = frame.offsets;
        commit({
          current: frame,
          previous: inline
            ? latest.previous
            : intent.kind === 'back'
              ? latest.previous.slice(0, -1)
              : leaving
                ? [...latest.previous, leaving]
                : [],
          next: inline
            ? latest.next
            : intent.kind === 'back' && leaving
              ? [leaving, ...latest.next]
              : intent.kind === 'forward'
                ? latest.next.slice(1)
                : [],
          revision: inline ? latest.revision : latest.revision + 1,
          pending: false,
          error: null,
          recovery: recovery === null ? null : { ...recovery, resolved: true },
        });
      } catch (error) {
        if (active.current !== controller || controller.signal.aborted) return;
        commit({
          ...stateRef.current,
          pending: false,
          error:
            error instanceof ScopeReadInterruption
              ? null
              : error instanceof Error
                ? error.message
                : 'Scene retrieval failed.',
          recovery:
            error instanceof ScopeReadInterruption ? { problem: error, resolved: false } : null,
        });
      }
    },
    [commit, initial, provider],
  );

  useEffect(() => {
    void run({ kind: 'initial' });
    return () => active.current?.abort();
  }, [run]);

  const select = useCallback(
    (selection: Selection | null, recordHistory = false) => {
      const latest = stateRef.current;
      const current = latest.current;
      if (!current || (selection && !selectionExists(current.scene, selection))) return;
      const history = recordHistory
        ? {
            previous: [
              ...latest.previous,
              { ...current, viewport: viewport.current, offsets: offsets.current },
            ],
            next: [],
          }
        : {};
      commit({ ...latest, ...history, current: { ...current, selection, section: 'overview' } });
    },
    [commit],
  );

  function section(value: string) {
    const latest = stateRef.current;
    if (latest.current) commit({ ...latest, current: { ...latest.current, section: value } });
  }

  return {
    ...state,
    run,
    select,
    section,
    recordViewport: (value: Viewport) => {
      viewport.current = value;
    },
    recordOffsets: (value: Readonly<Record<string, XYPosition>>) => {
      offsets.current = value;
    },
    retry: () => run(last.current),
    returnToOpenContext: () => {
      const latest = stateRef.current;
      if (latest.current && latest.recovery?.problem.state === 'context-refused')
        commit({ ...latest, recovery: { ...latest.recovery, resolved: true } });
    },
    cancel: () => {
      active.current?.abort();
      commit({ ...stateRef.current, pending: false });
    },
  };
}
