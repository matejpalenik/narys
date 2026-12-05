import type { MouseEvent, ReactNode } from 'react';
import type { MergeComparisonView } from '../view-contract';
import { Button } from '../../../ui/primitives/button';

const symbolMarks = {
  Class: 'C',
  Interface: 'I',
  Function: 'F',
  Method: 'M',
  Type: 'T',
  Module: '□',
  Call: '()',
  Symbol: '·',
} as const;

/** Presents a checked code symbol and only the members supplied for it. */
export interface CodeSymbol {
  readonly name: string;
  readonly kind: keyof typeof symbolMarks;
  readonly members: readonly string[];
}

/** Supplies the symbol, optional status and its contextual inspection action. */
export interface CodeSymbolCardProps {
  readonly symbol: CodeSymbol;
  readonly selected: boolean;
  readonly controlId: string;
  readonly status?: ReactNode;
  readonly change?: MergeComparisonView['changes'][number]['kind'] | undefined;
  readonly description?: string | undefined;
  readonly className?: string | undefined;
  readonly onInspect: (event: MouseEvent<HTMLButtonElement>) => void;
}

/** Opens revision-bound evidence from the classic code card. */
export function CodeSymbolCard({
  symbol,
  selected,
  controlId,
  status,
  change,
  description,
  className,
  onInspect,
}: CodeSymbolCardProps) {
  return (
    <Button
      className={className ? 'code-symbol ' + className : 'code-symbol'}
      variant="outline"
      type="button"
      data-map-control={controlId}
      data-change={change}
      aria-label={`Inspect ${symbol.name}`}
      aria-description={[symbol.kind, description, change].filter(Boolean).join(', ')}
      aria-pressed={selected}
      onClick={onInspect}
    >
      <span className="code-symbol-heading">
        <span className="code-symbol-mark" aria-hidden="true">
          {symbolMarks[symbol.kind]}
        </span>
        <strong>{symbol.name}</strong>
        <span className="code-symbol-qualifier">
          <small>{symbol.kind}</small>
          {change && (
            <span className="narys-change-label" data-change={change}>
              {change}
            </span>
          )}
        </span>
      </span>
      {(symbol.members.length > 0 || status) && (
        <span className="code-symbol-members">
          {symbol.members.map((member) => (
            <code key={member}>{member}</code>
          ))}
          {status}
        </span>
      )}
    </Button>
  );
}
