import { Button } from '@narys/ui/components/button';
import { ContextualInspection } from '@narys/ui/components/contextual-inspection';
import { Separator } from '@narys/ui/components/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@narys/ui/components/select';
import { ArrowLeft, ChevronRight, Database, Route } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { location, type WorkflowView } from '../../fixtures/projection/workflow-access';

export function WorkflowPicker({
  workflow,
  entries,
  select,
}: {
  workflow: WorkflowView;
  entries: ReadonlyMap<string, WorkflowView>;
  select: (value: WorkflowView) => void;
}) {
  return (
    <Select
      value={workflow.result.targetId}
      onValueChange={(id) => {
        const next = id && entries.get(id);
        if (next) select(next);
      }}
    >
      <SelectTrigger aria-label="Workflow" className="max-w-60 text-sm">
        <SelectValue>{workflow.root.target.node.label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {[...entries.values()].map(({ result, root }) => (
          <SelectItem key={result.targetId} value={result.targetId}>
            {root.target.node.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type Access = WorkflowView['sites'][number];
type Props = {
  workflow: WorkflowView;
  selected?: string;
  site?: Access;
  choose: (site: Access) => void;
  close: () => void;
};

function Trace({
  workflow,
  site,
  close,
}: {
  workflow: WorkflowView;
  site: Access;
  close: () => void;
}) {
  const [picked, setPicked] = useState(site.steps.length);
  const step = site.steps[picked];
  const source = step?.source ?? site.sql;
  const guarded = step ?? site.steps.findLast((s) => s.guards.length > 0);
  const guards = guarded?.guards ?? [];
  return (
    <div className="flex flex-col gap-3">
      <Button variant="link" className="h-6 self-start px-0 text-sm" onClick={close}>
        <ArrowLeft aria-hidden="true" />
        All data access
      </Button>
      <h2 className="font-heading text-xl font-semibold [overflow-wrap:anywhere]">
        {site.action} · {site.name}
      </h2>
      <section aria-label="Call path" className="flex flex-col gap-1">
        <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
          <Route className="size-4" aria-hidden="true" />
          Possible call path
        </h3>
        {[
          ...site.steps.map((s) => ({ label: s.callerName, binding: s.source })),
          { label: 'SQL definition', binding: site.sql },
        ].map(({ label, binding }, i) => (
          <Button
            key={binding.target.node.id}
            variant="ghost"
            aria-pressed={i === picked}
            className="h-9 justify-between gap-2 rounded-sm border border-border font-mono aria-pressed:border-action aria-pressed:bg-action/5 aria-pressed:text-action"
            onClick={() => setPicked(i)}
          >
            <span className="truncate">{label}</span>
            <span className="ms-auto text-xs">{location(binding)}</span>
            <ChevronRight aria-hidden="true" />
          </Button>
        ))}
      </section>
      {guards.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">On this path in {guarded?.callerName}</h3>
          {guards.map((guard, i) => (
            <div
              className="flex items-start justify-between gap-2 bg-muted px-2 py-1 text-xs"
              key={i}
            >
              <code className="[overflow-wrap:anywhere]">{guard.expression}</code>
              <span className="font-mono font-semibold">{String(guard.polarity)}</span>
            </div>
          ))}
        </div>
      )}
      {site.qualified && (
        <p className="text-sm text-muted-foreground">
          The statement also has a guard or transaction qualifier.
        </p>
      )}
      <div className="[&_[data-slot=card]]:shadow-none [&_pre]:text-sm [&_pre]:leading-5">
        <ContextualInspection
          key={source.target.node.id}
          target={source.target}
          heading={source.path.split('/').at(-1)}
          highlights={source.highlights}
          open
          onOpenChange={(value) => {
            if (!value) close();
          }}
          readSource={workflow.replay}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        One static path. Execution and commits are unverified.
      </p>
    </div>
  );
}

export function WorkflowPanel({ workflow, selected, site, choose, close }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current?.parentElement) ref.current.parentElement.scrollTop = 0;
  }, [site, selected, workflow]);
  const { result, sites } = workflow;
  const table = sites.find((s) => s.table.id === selected);
  const rootSelected = selected === workflow.root.target.node.id;
  const filtered = sites.filter(
    (s) =>
      !selected || rootSelected || s.table.id === selected || s.sql.target.node.id === selected,
  );
  return (
    <div ref={ref} className="flex flex-col gap-4">
      {result.workflowBasis === 'inferred' && (
        <p className="text-sm text-muted-foreground">
          Inferred workflow. Paths start at the selected entry.
        </p>
      )}
      {site ? (
        <Trace key={site.id} site={site} workflow={workflow} close={close} />
      ) : (
        <>
          {selected && (
            <Button variant="link" className="h-6 self-start px-0 text-sm" onClick={close}>
              <ArrowLeft aria-hidden="true" />
              All data access
            </Button>
          )}
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Database aria-hidden="true" className="size-4" />
              Workflow data access
            </p>
            <h2 className="font-heading text-xl font-semibold [overflow-wrap:anywhere]">
              {table?.name ?? result.name}
            </h2>
          </div>
          {rootSelected && (
            <ContextualInspection
              target={workflow.root.target}
              heading={workflow.root.path.split('/').at(-1)}
              highlights={workflow.root.highlights}
              readSource={workflow.replay}
              open
              onOpenChange={(open) => {
                if (!open) close();
              }}
            />
          )}
          <Separator decorative />
          {[true, false].map((read) => {
            const group = filtered.filter((s) => s.read === read);
            const title = read ? 'Possible reads' : 'Possible writes';
            return (
              <section key={title} aria-label={title} className="flex flex-col gap-1">
                <h3 className="mb-1 flex items-baseline gap-2 text-base font-semibold">
                  {title}
                  <span className="text-sm font-normal text-muted-foreground">{group.length}</span>
                </h3>
                {!group.length && (
                  <p className="text-sm text-muted-foreground">
                    No known {read ? 'reads' : 'writes'} in this selection.
                  </p>
                )}
                {group.map((s) => (
                  <Button
                    key={s.id}
                    variant="ghost"
                    className="h-11 w-full justify-between gap-2 rounded-sm border border-border font-mono text-sm hover:border-action hover:text-action"
                    onClick={() => choose(s)}
                  >
                    <span className="truncate">{s.name}</span>
                    <span className="ms-auto text-xs text-muted-foreground">{s.action}</span>
                    <ChevronRight aria-hidden="true" />
                  </Button>
                ))}
              </section>
            );
          })}
          <p className="text-sm text-muted-foreground">
            Only supported paths from this workflow are shown. Execution and commits are unverified.
          </p>
        </>
      )}
      {result.incomplete && (
        <p className="text-xs text-muted-foreground">
          Partial coverage. Some calls or control paths could not be resolved.
        </p>
      )}
    </div>
  );
}
