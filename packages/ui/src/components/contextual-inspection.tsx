'use client';

import type { PrimaryNode } from '@narys/projection/model';
import type {
  ScopedInspectorRequest,
  ScopedInspectorResponse,
} from '@narys/projection/scoped-model';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '#components/button';
import { Card } from '#components/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#components/collapsible';
import { SourceEvidenceContent, type SourceEvidenceProps } from '#components/source-evidence';
import { Spinner } from '#components/spinner';
import { cn } from '#lib/utils';

type SourceResponse = Extract<ScopedInspectorResponse, { section: 'source' }>;
type SourceRequest = Omit<Extract<ScopedInspectorRequest, { section: 'source' }>, 'resultHandle'>;

// The provider retains the result handle and enforces authorization. The panel only
// accepts evidence for the selected primary record in that exact result.
export type InspectionTarget = Pick<
  SourceResponse,
  'resultId' | 'scopeId' | 'sourceStatus' | 'context'
> & {
  readonly node: PrimaryNode;
  readonly request: SourceRequest;
};

type ReadProps = Omit<SourceEvidenceProps, 'source' | 'defaultDetailsOpen'> & {
  target: InspectionTarget;
  readSource: (request: SourceRequest, signal: AbortSignal) => Promise<SourceResponse>;
};

type InspectionProps = Omit<ReadProps, 'target'> & {
  target: InspectionTarget | null;
  heading?: string;
  focusOnOpen?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function matches(target: InspectionTarget, response: SourceResponse) {
  const { request, node, context } = target;
  return (
    response.schemaVersion === request.schemaVersion &&
    response.resultId === target.resultId &&
    response.snapshotId === request.snapshotId &&
    response.scopeId === target.scopeId &&
    response.sceneId === request.sceneId &&
    response.sourceStatus === target.sourceStatus &&
    response.context.kind === context.kind &&
    (context.kind === 'contextless' ||
      (response.context.kind === 'selected' &&
        JSON.stringify(response.context.ids) === JSON.stringify(context.ids))) &&
    response.selection.kind === 'node' &&
    response.selection.id === node.id &&
    response.citation.kind === 'record' &&
    response.citation.recordId === node.primaryId &&
    response.contributionId === request.contributionId &&
    response.data.location.id === request.evidenceId
  );
}

function EvidenceRead({
  target,
  readSource,
  onRetry,
  ...presentation
}: ReadProps & { onRetry: () => void; embedded?: boolean }) {
  const [result, setResult] = useState<SourceResponse | 'pending' | 'failed'>('pending');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        const response = await readSource(target.request, signal);
        if (!signal.aborted) setResult(matches(target, response) ? response : 'failed');
      } catch {
        if (!signal.aborted) setResult('failed');
      }
    }
    void read();
    return () => controller.abort();
  }, [target, readSource, attempt]);

  if (result === 'pending')
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
        Loading source…
      </p>
    );
  if (result === 'failed')
    return (
      <div className="flex items-center justify-between gap-3">
        <p role="alert">Could not load the source.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onRetry();
            setResult('pending');
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  return <SourceEvidenceContent {...presentation} source={result.data} />;
}

function inspectionKey(target: InspectionTarget) {
  const { node, request, context, resultId, scopeId, sourceStatus } = target;
  if (
    request.selection.kind !== 'node' ||
    request.selection.id !== node.id ||
    request.citation.kind !== 'record' ||
    request.citation.recordId !== node.primaryId
  )
    return null;

  // Remount the read before painting a different selection, even if the old transport ignores abort.
  return JSON.stringify([resultId, scopeId, sourceStatus, context, request]);
}

export function ContextualInspectionContent(props: ReadProps & { onRetry: () => void }) {
  const binding = inspectionKey(props.target);
  if (!binding) return null;
  return (
    <div role="region" aria-label="Inspector" className="flex min-w-0 flex-col gap-2 text-xs">
      <EvidenceRead key={binding} embedded {...props} />
    </div>
  );
}

export function ContextualInspection({
  target,
  open,
  onOpenChange,
  heading,
  focusOnOpen,
  ...read
}: InspectionProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open && focusOnOpen) trigger.current?.focus({ preventScroll: true });
  }, [open, focusOnOpen, target?.node.id]);
  const binding = target && inspectionKey(target);
  if (!target || !binding) return null;
  function focusTrigger() {
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className={cn(
        'nodrag nopan nowheel nokey flex max-h-full min-w-0',
        open && 'w-full max-w-md',
      )}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          focusTrigger();
          onOpenChange(false);
        }
      }}
    >
      <Card
        role={open ? 'region' : undefined}
        aria-label={open ? 'Inspector' : undefined}
        className={cn(
          'min-w-0 gap-3 leading-4',
          open
            ? 'w-full rounded-sm bg-popover p-4 text-popover-foreground shadow-md ring-0 inset-ring inset-ring-border'
            : 'w-fit overflow-visible bg-transparent p-0 ring-0',
        )}
      >
        <div className="flex items-center justify-between gap-3">
          {open && (
            <p
              dir="auto"
              className="min-w-0 font-heading text-sm font-semibold [overflow-wrap:anywhere]"
            >
              {heading ?? target.node.label}
            </p>
          )}
          <CollapsibleTrigger
            ref={trigger}
            aria-label={open ? 'Close inspector' : `Inspect source for ${target.node.label}`}
            className={
              open
                ? cn(
                    buttonVariants({ variant: 'ghost', size: 'icon' }),
                    'aria-expanded:bg-transparent aria-expanded:hover:bg-muted',
                  )
                : cn(buttonVariants({ variant: 'outline' }), 'bg-popover shadow-sm')
            }
          >
            {open ? <X aria-hidden="true" /> : 'Inspect source'}
          </CollapsibleTrigger>
        </div>
        {/* Leave room for the Details trigger and its focus ring at the scroll boundary. */}
        <CollapsibleContent className="-mx-1 -mb-2 flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-1 pb-2">
          {open && <EvidenceRead key={binding} target={target} onRetry={focusTrigger} {...read} />}
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}
