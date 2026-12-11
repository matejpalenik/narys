import { describe, expect, it } from 'vitest';

const Revision = Object.freeze({ starting: 0, earlier: 1, later: 2 } as const);
type Revision = (typeof Revision)[keyof typeof Revision];

const Event = Object.freeze({
  earlierFailed: 'earlier-failed',
  earlierChecked: 'earlier-checked',
  laterIndependent: 'later-independent',
  laterDependent: 'later-dependent',
  recheckCoverage: 'recheck-coverage',
  staleLease: 'stale-lease',
  interruptedWrite: 'interrupted-write',
} as const);
type Event = (typeof Event)[keyof typeof Event];

/** A published comparison always cites the later interval's own endpoints. */
const laterPair = { before: Revision.earlier, after: Revision.later } as const;

/** The revisions retained on the independently published comparison. */
interface ComparisonPair {
  readonly before: Revision;
  readonly after: Revision;
}

/** Tracks only effects that survived a committed write. */
interface State {
  readonly displayed: Revision;
  readonly earlier: 'pending' | 'gap' | 'covered';
  readonly laterComparison: ComparisonPair | undefined;
}

const initial: State = {
  displayed: Revision.starting,
  earlier: 'pending',
  laterComparison: undefined,
};

/** Enumerates the original bounded continuity model and its falsifying witness. */
class MergeContinuityModel {
  private constructor() {}

  public static apply(input: {
    readonly state: State;
    readonly event: Event;
    readonly requireContiguous?: boolean;
  }): State {
    const { state, event, requireContiguous = true } = input;
    switch (event) {
      case Event.earlierFailed:
        return state.earlier === 'covered' ? state : { ...state, earlier: 'gap' };
      case Event.earlierChecked:
        return {
          ...state,
          earlier: 'covered',
          displayed: state.displayed === Revision.starting ? Revision.earlier : state.displayed,
        };
      case Event.laterIndependent:
        return {
          ...state,
          laterComparison: laterPair,
          displayed:
            !requireContiguous || state.earlier === 'covered' ? Revision.later : state.displayed,
        };
      case Event.laterDependent:
        if (state.earlier !== 'covered') return state;
        return { ...state, laterComparison: laterPair, displayed: Revision.later };
      case Event.recheckCoverage:
        if (state.earlier !== 'covered' || state.laterComparison === undefined) return state;
        return { ...state, displayed: Revision.later };
      case Event.staleLease:
      case Event.interruptedWrite:
        return state;
    }
  }

  public static checkedHistories(maxEvents: number): number {
    return MergeContinuityModel.#count(initial, [], maxEvents);
  }

  static #count(state: State, history: readonly Event[], maxEvents: number): number {
    if (history.length === maxEvents) return 0;
    let checked = 0;
    for (const event of Object.values(Event)) {
      const prefix = [...history, event];
      const next = MergeContinuityModel.apply({ state, event });
      const earlierCovered = prefix.includes(Event.earlierChecked);
      const independentlyChecked = prefix.includes(Event.laterIndependent);
      const earlierIndex = prefix.indexOf(Event.earlierChecked);
      const dependentAfterRecovery =
        earlierIndex !== -1 && prefix.slice(earlierIndex + 1).includes(Event.laterDependent);
      if (
        (!earlierCovered && next.displayed !== Revision.starting) ||
        (next.laterComparison !== undefined && !independentlyChecked && !dependentAfterRecovery) ||
        (next.laterComparison !== undefined &&
          (next.laterComparison.before !== Revision.earlier ||
            next.laterComparison.after !== Revision.later)) ||
        ((event === Event.staleLease || event === Event.interruptedWrite) && next !== state)
      ) {
        throw new Error('Continuity invariant failed after ' + prefix.join(', '));
      }
      checked += 1 + MergeContinuityModel.#count(next, prefix, maxEvents);
    }
    return checked;
  }
}

describe('PROP-003 contiguous map advancement model', () => {
  it('preserves the last covered map and later comparison pair across bounded interleavings', () => {
    expect(MergeContinuityModel.checkedHistories(5)).toBe(19_607);
  });

  it('exhibits the advancing-past-a-gap witness when the continuity guard is removed', () => {
    const unresolved = MergeContinuityModel.apply({ state: initial, event: Event.earlierFailed });
    expect(
      MergeContinuityModel.apply({ state: unresolved, event: Event.laterIndependent }),
    ).toEqual({
      earlier: 'gap',
      displayed: Revision.starting,
      laterComparison: laterPair,
    });
    expect(
      MergeContinuityModel.apply({
        state: unresolved,
        event: Event.laterIndependent,
        requireContiguous: false,
      }),
    ).toMatchObject({
      earlier: 'gap',
      displayed: Revision.later,
    });

    const isolated = MergeContinuityModel.apply({
      state: unresolved,
      event: Event.laterIndependent,
    });
    const recovered = MergeContinuityModel.apply({ state: isolated, event: Event.earlierChecked });
    expect(MergeContinuityModel.apply({ state: recovered, event: Event.recheckCoverage })).toEqual({
      earlier: 'covered',
      displayed: Revision.later,
      laterComparison: laterPair,
    });
  });
});
