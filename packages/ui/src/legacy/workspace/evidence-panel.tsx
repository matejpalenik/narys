'use client';

import {
  Braces,
  Check,
  ChevronDown,
  CircleHelp,
  ExternalLink,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useId, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { cn } from '#legacy-lib/utils';
import { Badge } from '../components/badge';
import { Button, buttonVariants } from '../components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../components/collapsible';

/** Supplies the visual frame and contextual header for an evidence inspector. */
export interface EvidencePanelProps {
  readonly id?: string | undefined;
  readonly layout?: 'overlay' | 'docked';
  readonly title: string;
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  readonly leading?: ReactNode;
  readonly meta?: ReactNode;
  readonly dismissLabel?: string;
  readonly onDismiss?: (() => void) | undefined;
  readonly onKeyDown?: KeyboardEventHandler<HTMLElement> | undefined;
  readonly children: ReactNode;
}

/** Frames evidence beside the map without replacing the workspace. */
export function EvidencePanel({
  id,
  layout = 'overlay',
  title,
  titleRef,
  leading,
  meta,
  onDismiss,
  dismissLabel = 'Close inspector',
  onKeyDown,
  children,
}: EvidencePanelProps) {
  const heading = useId();
  return (
    <aside
      className={layout === 'docked' ? 'density-inspector' : 'inspector'}
      id={id}
      aria-labelledby={heading}
      onKeyDown={onKeyDown}
    >
      <div className="inspector-heading">
        {(leading || onDismiss) && (
          <div className="inspector-topline">
            {leading}
            {onDismiss && (
              <Button
                variant="outline"
                size="icon-sm"
                className="dismiss"
                type="button"
                aria-label={dismissLabel}
                onClick={onDismiss}
              >
                <X size={17} aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
        {meta}
        <h2 id={heading} tabIndex={-1} ref={titleRef}>
          {title}
        </h2>
      </div>
      <div className="inspector-body">{children}</div>
    </aside>
  );
}

/** Describes one excerpt and its optional directly addressable source. */
export interface SourceExcerpt {
  readonly path: string;
  readonly code: string;
  readonly label?: string | undefined;
  readonly range?: string | undefined;
  readonly href?: string | undefined;
}

/** Distinguishes retained source from temporarily unavailable evidence. */
export type EvidencePresentation =
  | {
      readonly kind: 'available';
      readonly excerpts: readonly SourceExcerpt[];
      readonly expanded?: boolean;
    }
  | { readonly kind: 'unavailable'; readonly reason: string };

/** Supplies the exact revision and the evidence to disclose at that revision. */
export interface EvidenceDisclosureProps {
  readonly evidence?: EvidencePresentation | undefined;
  readonly revision: string;
}

/** Discloses retained source using the shared shadcn Collapsible control. */
export function EvidenceDisclosure({ evidence, revision }: EvidenceDisclosureProps) {
  if (!evidence) return null;
  if (evidence.kind === 'unavailable')
    return (
      <div className="detail-section" aria-label="Source evidence">
        <h3>Source temporarily unavailable</h3>
        <p>{evidence.reason}</p>
        <code>{revision}</code>
      </div>
    );
  if (!evidence.excerpts.length) return null;
  return (
    <Collapsible className="evidence-disclosure" defaultOpen={evidence.expanded ?? false}>
      <CollapsibleTrigger
        data-variant="ghost"
        data-size="default"
        className={cn(buttonVariants({ variant: 'ghost' }), 'evidence-trigger')}
      >
        <Braces size={16} aria-hidden="true" />
        <span>
          Inspect source at <code>{revision}</code>
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="source-excerpts">
          {evidence.excerpts.map(({ label, path, range, href, code }) => {
            const reference = range ? `${path} · ${range}` : path;
            return (
              <div key={`${label ?? ''}/${reference}`}>
                {label && <p>{label}</p>}
                {href ? (
                  <Button
                    variant="link"
                    className="inspector-reference"
                    render={<a href={href} target="_blank" rel="noreferrer" />}
                  >
                    <code>{reference}</code>
                    <ExternalLink size={13} aria-hidden="true" />
                  </Button>
                ) : (
                  <code>{reference}</code>
                )}
                <pre>{code}</pre>
              </div>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Supplies the evidence state and its visible label. */
export interface EvidenceStatusProps {
  readonly kind: 'supported' | 'unconfirmed' | 'divergence';
  readonly children: string;
}

/** Distinguishes source support, uncertainty, and potential divergence. */
export function EvidenceStatus({ kind, children }: EvidenceStatusProps) {
  const Icon = kind === 'supported' ? Check : kind === 'divergence' ? TriangleAlert : CircleHelp;
  return (
    <Badge variant="outline" className="status-tag" data-kind={kind}>
      <Icon size={13} aria-hidden="true" />
      {children}
    </Badge>
  );
}
