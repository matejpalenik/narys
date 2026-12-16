import { Badge } from '@narys/ui/components/badge';
import { Button, buttonVariants } from '@narys/ui/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@narys/ui/components/collapsible';
import { ContextualInspectionContent } from '@narys/ui/components/contextual-inspection';
import type { MapInspection } from '@narys/ui/lib/architecture-map-layout';
import { cn } from '@narys/ui/lib/utils';
import { ChevronRight, FileCode, X, type LucideIcon } from 'lucide-react';
import { type ComponentProps, type ReactNode, type Ref, useRef } from 'react';
import { location } from '../../fixtures/projection/workflow-access';

export function InspectorHeader({
  icon: Icon,
  kind,
  title,
  binding,
  inspect,
  close,
  closeLabel = 'Close inspector',
}: {
  icon: LucideIcon;
  kind: string;
  title: string;
  binding?: MapInspection;
  inspect: () => void;
  close?: () => void;
  closeLabel?: string;
}) {
  return (
    <header className="flex min-w-0 flex-col gap-0.5 bg-card pb-3 lg:sticky lg:top-0 lg:z-10 lg:pt-3">
      <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{kind}</span>
        {binding && (
          <Button
            variant="link"
            size="sm"
            className="ms-auto min-w-0 shrink px-0 font-mono"
            aria-label={'Inspect ' + kind.toLowerCase() + ' at ' + location(binding)}
            onClick={inspect}
          >
            <span className="truncate">{location(binding)}</span>
          </Button>
        )}
        {close && (
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn('-me-1.5', !binding && 'ms-auto')}
            aria-label={closeLabel}
            onClick={close}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <h2 className="font-heading text-lg leading-6 font-semibold [overflow-wrap:anywhere]">
        {title}
      </h2>
    </header>
  );
}

type Disclosure = Pick<
  ComponentProps<typeof Collapsible>,
  'open' | 'defaultOpen' | 'onOpenChange'
> & {
  children?: ReactNode;
};

export function InspectorSection({
  icon: Icon,
  title,
  count,
  summary,
  triggerRef,
  primary,
  children,
  ...state
}: Disclosure & {
  icon: LucideIcon;
  title: string;
  count?: number;
  summary?: ReactNode;
  triggerRef?: Ref<HTMLButtonElement>;
  primary?: boolean;
}) {
  return (
    <Collapsible {...state} className="min-w-0 shrink-0 border-t">
      <h3>
        <CollapsibleTrigger
          ref={triggerRef}
          data-inspector-focus={primary ? '' : undefined}
          className={cn(
            buttonVariants({ variant: 'ghost' }),
            'group/section h-auto min-h-10 w-full justify-start gap-2 border-0 px-0 text-start text-sm font-semibold aria-expanded:bg-transparent aria-expanded:hover:bg-muted',
          )}
        >
          <Icon aria-hidden="true" className="text-muted-foreground" />
          {title}
          {count !== undefined && (
            <Badge
              variant="secondary"
              className="h-4.5 min-w-4.5 rounded-sm px-1 tabular-nums text-muted-foreground"
            >
              {count}
            </Badge>
          )}
          {summary}
          <ChevronRight
            className="ms-auto size-3.5 text-muted-foreground group-aria-expanded/section:rotate-90"
            aria-hidden="true"
          />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="min-w-0 pb-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function InspectorSource({
  binding,
  readSource,
  resolveGitHubLink,
  caption,
  lines,
  primary,
  open,
  onOpenChange,
  children,
}: Disclosure &
  Pick<ComponentProps<typeof ContextualInspectionContent>, 'readSource' | 'resolveGitHubLink'> & {
    binding: MapInspection;
    caption?: string;
    lines?: string;
    primary?: boolean;
  }) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <InspectorSection
      title="Source"
      icon={FileCode}
      triggerRef={trigger}
      open={open}
      primary={primary}
      onOpenChange={onOpenChange}
      summary={
        <span className="flex min-w-0 flex-1 items-baseline gap-2 text-xs font-normal text-muted-foreground">
          {caption && <span className="truncate">{caption}</span>}
          {!open && lines && <span className="ms-auto shrink-0 font-mono">{lines}</span>}
        </span>
      }
    >
      <ContextualInspectionContent
        target={binding.target}
        highlights={binding.highlights}
        invocationResolution={binding.invocationResolution}
        readSource={readSource}
        resolveGitHubLink={resolveGitHubLink}
        onRetry={() => trigger.current?.focus()}
      />
      {children}
    </InspectorSection>
  );
}
