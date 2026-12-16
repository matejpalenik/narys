import type { BranchView } from '../../fixtures/projection/branches';

type Result = BranchView['result'];
type Guard = BranchView['paths'][number]['guards'][number] & { guardExpression: string };
type Fact = NonNullable<Result['predicates']>[number];

// Only format an identifier after the projection has established its role.
function words(identifier: string) {
  const part = identifier.split('.').at(-1) ?? '';
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/u.test(part)) return;
  return part
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();
}

function title(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function semantic({ test, reference }: Fact, positive: boolean) {
  const name = words(reference);
  if (!name) return;
  const subject = title(name);
  switch (test.kind) {
    case 'positive-count':
      if (/^[a-z]+ed$/u.test(name)) return (positive ? 'At least one ' : 'Nothing ') + name;
      return subject + (positive ? ' above zero' : ' is zero');
    case 'boolean': {
      const owner = words(reference.split('.').at(-2) ?? '');
      if (name === 'enabled' || name === 'disabled') {
        const state = positive === (name === 'enabled') ? 'enabled' : 'disabled';
        return title((owner ? owner + ' ' : '') + state);
      }
      if (name.startsWith('can ')) return (positive ? 'Can ' : 'Cannot ') + name.slice(4);
      if (name.startsWith('is ')) {
        return title((owner ? owner + ' ' : '') + (positive ? '' : 'not ') + name.slice(3));
      }
      return subject + (positive ? ' enabled' : ' disabled');
    }
    case 'method': {
      const action = words(test.method);
      if (action?.startsWith('can ')) return (positive ? 'Can ' : 'Cannot ') + action.slice(4);
      return;
    }
    case 'present':
      return subject + (positive ? ' present' : ' missing');
    case 'property': {
      if (test.key.includes('.')) return;
      const key = words(test.key);
      return key && title(key) + (positive ? ' present' : ' missing');
    }
    case 'empty': {
      const collection = words(reference.slice(0, -'.length'.length));
      return collection && title(collection) + (positive ? ' empty' : ' not empty');
    }
    case 'blank':
      return subject + (positive ? ' blank' : ' not blank');
    case 'null':
      return subject + (positive ? ' is null' : ' isn’t null');
    case 'type': {
      // A successful typeof object check still allows null.
      if (test.type === 'object' && positive) return 'Object or null';
      if (
        ![
          'object',
          'string',
          'number',
          'boolean',
          'function',
          'symbol',
          'bigint',
          'undefined',
        ].includes(test.type)
      )
        return;
      const article = test.type === 'undefined' ? '' : test.type === 'object' ? 'an ' : 'a ';
      return subject + (positive ? ' is ' : ' isn’t ') + article + test.type;
    }
    case 'equals':
      return subject + (positive ? ' is ' : ' isn’t ') + JSON.stringify(test.value);
    case 'at-least': {
      // The opposite of >= need not be < (NaN).
      const limit = words(test.limit);
      if (positive && limit) return title(limit) + ' reached';
      return;
    }
  }
}

/** Short captions are optional. The exact ordered guard results remain accessible. */
export class PathLabels {
  readonly #predicates: readonly Fact[];
  public constructor(result: Result) {
    this.#predicates = result.predicates ?? [];
  }

  #fact(guard: Guard) {
    return this.#predicates.find(
      (p) =>
        p.pointId === guard.sourceId &&
        p.guardId === guard.guardId &&
        p.expression === guard.guardExpression,
    );
  }

  public skipped(guard: Guard) {
    const fact = this.#fact(guard);
    const flag = fact?.test.kind === 'boolean' && words(fact.reference);
    return (flag ? title(flag) : 'Next') + ' check skipped';
  }

  public result(guard: Guard) {
    const fact = this.#fact(guard);
    const label = fact && semantic(fact, guard.transitionKind === fact.positiveOn);
    return (
      label ||
      (guard.transitionKind === 'true' ? guard.guardExpression : guard.guardExpression + ' → false')
    );
  }
}
