'use client';

import type { Detail, EvidenceLocation, SourceResult } from '@narys/projection/inspector-model';
import { ChevronDown, ExternalLink, FileCode } from 'lucide-react';
import { Fragment, useId, type ReactNode } from 'react';
import { Button, buttonVariants } from '#components/button';
import { Card } from '#components/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#components/collapsible';
import { Separator } from '#components/separator';
import { cn } from '#lib/utils';

const failures = {
  unavailable: ['Unavailable', 'The source file is unavailable at this revision.'],
  'integrity-failure': [
    'Unverified',
    'The source could not be verified against the pinned location.',
  ],
  'too-large': ['Too large', 'This excerpt exceeds the display limit.'],
} as const;

const syntax = {
  keyword: 'text-violet-800 dark:text-violet-300',
  function: 'text-blue-800 dark:text-blue-300',
};

// JavaScript slices use UTF-16 offsets, unlike the byte offsets in the source location.
export type SourceHighlight = { start: number; end: number; kind: keyof typeof syntax };

export type SourceEvidenceProps = {
  // The host clears this result immediately when the inspection binding changes.
  source: SourceResult | null;
  highlights?: readonly SourceHighlight[];
  invocationResolution?: Extract<Detail, { kind: 'invocation' }>['resolution'];
  // Only the host can authorize the repository and map its revision to a pinned Git commit.
  resolveGitHubLink?: (location: EvidenceLocation) => string | undefined;
  defaultDetailsOpen?: boolean;
};

function highlighted(excerpt: string, ranges: readonly SourceHighlight[] = []) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const { start, end, kind } of ranges) {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < cursor ||
      end <= start ||
      end > excerpt.length ||
      !Object.hasOwn(syntax, kind)
    )
      return excerpt;
    const gap = excerpt.slice(cursor, start);
    parts.push(gap);
    parts.push(
      <Fragment key={start}>
        {kind === 'function' && /^\S+$/u.test(gap) && <wbr />}
        <span className={syntax[kind]}>{excerpt.slice(start, end)}</span>
      </Fragment>,
    );
    cursor = end;
  }
  parts.push(excerpt.slice(cursor));
  return parts;
}

function SourceDetails({
  location,
  defaultOpen,
  verification,
}: {
  location: EvidenceLocation;
  defaultOpen: boolean;
  verification: string | undefined;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-muted-foreground">
          {verification && <span className="font-medium">{verification}</span>}
          <bdi dir="ltr" className="min-w-0 font-mono [overflow-wrap:anywhere]">
            {location.repositoryIdentifier}
          </bdi>
        </div>
        <CollapsibleTrigger
          aria-label="Source details"
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'xs' }),
            'group/details -my-1 text-muted-foreground',
          )}
        >
          Details
          <ChevronDown
            aria-hidden="true"
            className="size-4 group-aria-expanded/details:rotate-180"
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <dl className="mt-3 grid min-w-0 gap-3 border-t pt-3 [overflow-wrap:anywhere]">
          <div className="grid gap-1">
            <dt className="font-medium">Revision</dt>
            <dd dir="ltr" className="font-mono">
              {location.revisionIdentifier}
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="font-medium">File SHA-256</dt>
            <dd dir="ltr" className="font-mono">
              {location.fileSha256}
            </dd>
          </div>
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SourceEvidence(props: SourceEvidenceProps) {
  const heading = useId();
  if (!props.source) return null;
  return (
    <Card
      role="region"
      aria-labelledby={heading}
      className="w-full max-w-md min-w-0 gap-3 rounded-sm bg-popover p-4 leading-4 text-popover-foreground shadow-md ring-0 inset-ring inset-ring-border"
    >
      <SourceEvidenceContent {...props} source={props.source} headingId={heading} />
    </Card>
  );
}

export function SourceEvidenceContent({
  source,
  headingId,
  embedded,
  highlights,
  invocationResolution,
  resolveGitHubLink,
  defaultDetailsOpen = false,
}: SourceEvidenceProps & { source: SourceResult; headingId?: string; embedded?: boolean }) {
  const { location, status } = source;
  const { path, startLine, endLine } = location;
  const lines = startLine === endLine ? `Line ${startLine}` : `Lines ${startLine}–${endLine}`;
  const link = status === 'verified' ? resolveGitHubLink?.(location) : undefined;
  const anchor = startLine === endLine ? `#L${startLine}` : `#L${startLine}-L${endLine}`;
  const pinned =
    link?.endsWith('/' + path.split('/').map(encodeURIComponent).join('/') + anchor) &&
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[a-f0-9]{40}\/[^?#]+#/u.test(link);
  const verification = status === 'verified' ? 'Verified excerpt' : failures[status][0];
  return (
    <>
      {!embedded && (
        <>
          <div className="flex items-center gap-2">
            <FileCode aria-hidden="true" className="size-4 shrink-0" />
            <h2 id={headingId} className="flex-1 font-heading text-base leading-6 font-semibold">
              Source evidence
            </h2>
            <span className="font-medium text-muted-foreground">{verification}</span>
          </div>
          <Separator decorative />
        </>
      )}
      <div className="grid min-w-0 gap-2">
        <div className="flex items-center justify-between gap-2 font-mono">
          <div className="flex min-w-0 items-center gap-1">
            <bdi dir="ltr" className="max-w-50 min-w-0 font-medium [overflow-wrap:anywhere]">
              {path.split('/').map((part, index, parts) => (
                <Fragment key={parts.slice(0, index + 1).join('/')}>
                  {index > 0 && (
                    <>
                      /<wbr />
                    </>
                  )}
                  {part}
                </Fragment>
              ))}
            </bdi>
            {pinned && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Open ${path} at ${lines.toLowerCase()} on GitHub (new tab)`}
                render={<a href={link} target="_blank" rel="noopener noreferrer" />}
              >
                <ExternalLink aria-hidden="true" />
              </Button>
            )}
          </div>
          <span dir="ltr" className="shrink-0 text-muted-foreground">
            {lines}
          </span>
        </div>
        {status === 'verified' ? (
          <pre
            dir="ltr"
            className={cn(
              'min-w-0 bg-muted p-3 font-mono whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]',
              embedded && 'rounded-sm p-2.5 text-[0.8125rem] leading-5',
            )}
          >
            <code>{highlighted(source.excerpt, highlights)}</code>
          </pre>
        ) : (
          <p className="bg-muted p-3 text-foreground">{failures[status][1]}</p>
        )}
        {status === 'verified' && invocationResolution === 'declared-only' && (
          <p className="text-muted-foreground">
            The code identifies a declaration. It does not show which implementation is used or
            whether the call ran.
          </p>
        )}
      </div>
      <SourceDetails
        key={location.id + status}
        location={location}
        verification={embedded ? verification : undefined}
        defaultOpen={defaultDetailsOpen}
      />
    </>
  );
}
