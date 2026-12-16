import { Button } from '@narys/ui/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@narys/ui/components/collapsible';
import { ContextualInspection } from '@narys/ui/components/contextual-inspection';
import { Separator } from '@narys/ui/components/separator';

import { ArrowRight, ChevronRight, Database, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RelationAccess, sqlViews } from '../../fixtures/projection/sql-access';
function FileContext({
  line,
  source,
  name,
  title,
}: {
  line: number;
  source: string;
  name: string;
  title: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const current = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (expanded) current.current?.scrollIntoView({ block: 'center' });
  }, [line, expanded]);
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <CollapsibleTrigger render={<Button variant="link" className="px-0 text-sm" />}>
        {(expanded ? 'Close ' : 'Open ') + name} <ArrowRight aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre
          aria-label={title + ' ' + name}
          tabIndex={0}
          className="max-h-64 overflow-auto bg-muted py-2 text-xs leading-5"
        >
          {source.split('\n').map((text, index) => {
            const number = index + 1;
            const active = line === number;
            return (
              <span
                key={number}
                ref={active ? current : undefined}
                aria-current={active || undefined}
                className="block min-w-full w-max px-2 aria-current:bg-action/10 aria-current:text-action"
              >
                <span className="me-3 inline-block w-5 text-end text-muted-foreground">
                  {number}
                </span>
                {text}
              </span>
            );
          })}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

type Props = {
  title: string;
  table: RelationAccess;
  access: ReturnType<typeof sqlViews>;
  method?: string;
  statement?: string;
  select: (statement?: string) => void;
  show?: () => void;
  close: () => void;
};

function TableReferences({
  table,
  statement,
  select,
}: Pick<Props, 'table' | 'statement' | 'select'>) {
  return (
    <div className="flex flex-col gap-5">
      {[true, false].map((read) => {
        const group = read ? 'Possible reads' : 'Possible writes';
        const sites = table.sites.filter((site) => site.read === read);
        return (
          <section key={group} className="flex flex-col gap-1">
            <h3 className="mb-1 flex items-baseline gap-2 text-base font-semibold">
              {group}
              <span className="text-sm font-normal text-muted-foreground">{sites.length}</span>
            </h3>
            {!sites.length && (
              <p className="text-sm text-muted-foreground">
                No known {read ? 'reads' : 'writes'} in this snapshot.
              </p>
            )}
            {sites.map((ref) => (
              <Button
                key={ref.id}
                variant="ghost"
                aria-pressed={statement === ref.id}
                className="h-10 w-full justify-between rounded-sm border border-border font-mono text-sm aria-pressed:border-action aria-pressed:bg-action/5 aria-pressed:text-action"
                onClick={() => select(ref.id)}
              >
                <span>{ref.action}</span>{' '}
                <span className="ms-auto truncate text-sm">{'at ' + ref.location}</span>
                <ChevronRight aria-hidden="true" />
              </Button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function TablePanel({
  title,
  table,
  access,
  method,
  statement,
  select,
  show,
  close,
}: Props) {
  const site = table.sites.find((s) => s.id === statement);
  const binding = site?.binding;
  const source = binding && access.files.get(binding.path);
  const panel = useRef<HTMLDivElement>(null);
  const evidence = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = evidence.current;
    if (!statement || !element) return;
    // The pinned source arrives after the loading message. Reveal the final excerpt only once.
    const observer = new ResizeObserver(() => {
      if (!element.querySelector('code, [role=alert]')) return;
      observer.disconnect();
      element.scrollIntoView({ block: 'nearest' });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [statement]);

  return (
    <div ref={panel} className="flex flex-col gap-3 lg:gap-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          <Database aria-hidden="true" className="size-4" />
          Database / Table
        </span>
        <Button variant="ghost" size="icon" aria-label="Close table" onClick={close}>
          <X />
        </Button>
      </div>
      <h2 className="font-mono text-2xl font-semibold [overflow-wrap:anywhere] sm:text-3xl">
        {table.name}
      </h2>
      {show && table.sites.length > 0 && (
        <Button onClick={show} className="self-start">
          Show statements <ArrowRight aria-hidden="true" />
        </Button>
      )}
      {table.gapIds.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Partial SQL coverage. Some statements could not be resolved.
        </p>
      )}
      <Separator decorative />
      <TableReferences table={table} statement={statement} select={select} />
      {binding && (
        <div
          ref={evidence}
          className="shrink-0 [&_[data-slot=card]]:shadow-none [&_pre]:text-sm [&_pre]:leading-5"
        >
          <ContextualInspection
            target={binding.target}
            heading={binding.path.split('/').at(-1)}
            highlights={binding.highlights}
            invocationResolution={binding.invocationResolution}
            open
            onOpenChange={(value) => {
              if (value) return;

              panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus();
              select(undefined);
            }}
            readSource={access.replay}
          />
          {source && (
            <FileContext
              key={statement}
              line={binding.startLine}
              source={source}
              name={binding.path.split('/').at(-1) ?? binding.path}
              title={title}
            />
          )}
          {site?.qualified && (
            <p className="text-sm text-muted-foreground">
              This effect has a guard or transaction qualifier.
            </p>
          )}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {statement && method
          ? 'Whether ' + method + ' runs this statement is unknown.'
          : 'These statements may access this table. Execution and commits are unverified.'}
      </p>
    </div>
  );
}
