import type { LocalRange } from './sir-local-origins';

/** Syntax of one exact source occurrence. These are transient observations, not snapshot fields. */
export type NodeSyntax =
  | {
      kind: 'Decision';
      expression: string;
      operator: 'and' | 'or' | 'single';
      operands: string[];
      negatedCheck?: string;
    }
  | { kind: 'MultiWaySelection'; subject: string }
  | { kind: 'CollectionIteration'; binding: string }
  | { kind: 'CallSite'; callee: string; arguments: number }
  | {
      kind: 'Assignment';
      operation: 'initialize' | 'assign' | 'increment' | 'decrement' | 'extract';
      name: string;
      callee?: string;
    }
  | {
      kind: 'Return';
      result:
        | 'literal'
        | 'name'
        | 'call'
        | 'fields'
        | 'status'
        | 'empty'
        | 'value'
        | 'json'
        | 'comparison'
        | 'conditional';
      value: string;
    }
  | { kind: 'Throw'; constructorName?: string }
  | { kind: 'Continue' | 'Break'; label?: string };

/** A language adapter must match the entire span and the requested kind. */
export interface NodeSyntaxAnalysis {
  describe(file: string, text: string, span: LocalRange, kind: string): NodeSyntax | undefined;
}
