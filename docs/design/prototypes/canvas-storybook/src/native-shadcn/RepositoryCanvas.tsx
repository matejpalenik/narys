import { Panel, useReactFlow, type NodeProps } from "@xyflow/react";
import { ArrowRight, ArrowUpRight, Braces, ChevronDown, ChevronRight, GripVertical, Maximize, Minus, Plus, X } from "lucide-react";
import { memo, useId } from "react";
import type { CanvasInspectorProps } from "../narys-repository/Components/CanvasSourceInspector";
import type { WorkflowCanvasPresentation } from "../narys-repository/Components/ExpandableWorkflowCanvas";
import { FlowHandles } from "../narys-repository/Components/FlowHandles";
import { moveFlowCardWithKey } from "../narys-repository/Components/CanvasNode";
import type { FlowCard } from "../narys-repository/Components/flow-types";
import { narysRepositorySnapshot } from "../narys-repository-fixture";
import { SourceExcerpts } from "./SourceExcerpts";
import { Badge } from "./ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "./ui/breadcrumb";
import { Button } from "./ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Separator } from "./ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import "./repository-canvas.css";

const NativeFlowCard = memo(function NativeFlowCard({ data }: NodeProps<FlowCard>) {
  const { state, selected, focused, located, onSelect, onFocus, onMove, drilldown } = data;
  const title = state.title;
  const expandLabel = `${drilldown?.expanded ? "Collapse" : "Expand"} ${title}`;
  const DrilldownIcon = drilldown?.expanded ? ChevronDown : ChevronRight;

  return (
    <>
      <FlowHandles />
      <Card size="sm" className="h-full justify-center py-0 data-[located=true]:ring-2 data-[located=true]:ring-ring"
        data-located={selected || focused || located}>
        <CardHeader className="flex items-center gap-1 px-2">
          {onMove && (
            <Button type="button" variant="ghost" size="icon-xs" className="posthog-flow-drag-handle nopan shrink-0 cursor-grab touch-none active:cursor-grabbing"
              aria-label={`Move ${title}`} aria-description="Use the arrow keys to move this card."
              title="Drag to move or use the arrow keys" onKeyDown={event => moveFlowCardWithKey(event, onMove)}>
              <GripVertical />
            </Button>
          )}
          <CardTitle className="min-w-0 flex-1">
            <Button type="button" variant={focused ? "secondary" : "ghost"}
              className="nodrag nopan h-auto w-full flex-col items-start gap-0.5 px-1.5 py-0.5"
              aria-label={onFocus ? `Focus ${title} on canvas` : `Inspect ${title}`}
              aria-pressed={onFocus ? focused : selected} onClick={onFocus ?? onSelect}
              data-flow-step={onFocus ? undefined : state.id}>
              {state.kindLabel && <Badge variant="outline" className="max-w-full"><span className="truncate">{state.kindLabel}</span></Badge>}
              <span className="max-w-full truncate" title={title}>{title}</span>
            </Button>
          </CardTitle>
          {drilldown && (
            <Button type="button" variant="ghost" size="icon-xs" className="nodrag nopan shrink-0"
              aria-expanded={drilldown.expanded} aria-label={expandLabel} title={expandLabel}
              onClick={drilldown.onOpen} data-flow-open={`${state.id}:${drilldown.id}`}>
              <DrilldownIcon />
            </Button>
          )}
          {onFocus && (
            <Button type="button" variant={selected ? "secondary" : "ghost"} size="icon-xs" className="nodrag nopan shrink-0"
              aria-pressed={selected} aria-label={`Inspect ${title}`} title={`Inspect ${title}`}
              onClick={onSelect} data-flow-step={state.id}>
              <Braces />
            </Button>
          )}
        </CardHeader>
      </Card>
    </>
  );
});

function CanvasControls({ onFit }: { readonly onFit: () => void }) {
  const { zoomIn, zoomOut } = useReactFlow();
  return (
    <Panel position="bottom-left" className="native-canvas-tools">
      <Card size="sm" className="py-1">
        <CardContent role="group" aria-label="Canvas view" className="flex items-center gap-1 px-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in"
            onClick={() => void zoomIn()}><Plus /></Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out"
            onClick={() => void zoomOut()}><Minus /></Button>
          <Separator orientation="vertical" className="data-vertical:h-4" />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Fit canvas" title="Fit canvas"
            onClick={onFit}><Maximize /></Button>
        </CardContent>
      </Card>
    </Panel>
  );
}

function CanvasProjectBar() {
  const { revision, url } = narysRepositorySnapshot;
  const shortRevision = revision.slice(0, 7);
  return (
    <header className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>Narys</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem><BreadcrumbPage>Architecture canvas</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Button variant="outline" size="sm" className="font-mono"
        aria-label={`Open source revision ${shortRevision} on GitHub`}
        render={<a href={url} target="_blank" rel="noreferrer" />}>
        {shortRevision}<ArrowUpRight data-icon="inline-end" />
      </Button>
    </header>
  );
}

function CanvasInspector({ evidence, links, onNavigate, onDismiss }: CanvasInspectorProps) {
  const heading = useId();
  const distinctLinks = [...new Map(links.map(link => [link.target, link])).values()];
  return (
    <aside className="native-canvas-inspector min-h-0 min-w-0 p-2" aria-labelledby={heading}>
      <Card size="sm" className="h-full">
        <CardHeader>
          <CardTitle><h2 id={heading} data-workflow-inspector tabIndex={-1}>{evidence.title}</h2></CardTitle>
          <CardDescription>{evidence.detail}</CardDescription>
          <CardAction>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Close inspector" title="Close inspector"
              onClick={onDismiss}><X /></Button>
          </CardAction>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 overflow-auto">
          {distinctLinks.length ? (
            <Tabs key={evidence.id} defaultValue="source" activation="automatic">
              <TabsList aria-label="Component details">
                <TabsTrigger value="source">Source</TabsTrigger>
                <TabsTrigger value="related">Related</TabsTrigger>
              </TabsList>
              <TabsContent value="source"><SourceExcerpts excerpts={evidence.sources} /></TabsContent>
              <TabsContent value="related">
                <ul className="flex flex-col gap-1 pt-2">
                  {distinctLinks.map(link => (
                    <li key={link.target}>
                      <Button type="button" variant="ghost" className="h-auto w-full justify-between px-2 py-1.5 text-left whitespace-normal"
                        data-handoff-control={`source-${link.target}`} onClick={() => onNavigate(link.target)}>
                        {link.label}<ArrowRight data-icon="inline-end" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </TabsContent>
            </Tabs>
          ) : <SourceExcerpts excerpts={evidence.sources} />}
        </CardContent>
      </Card>
    </aside>
  );
}

export const nativeRepositoryCanvasPresentation = {
  className: "native-repository-canvas",
  graph: { Node: NativeFlowCard, Controls: CanvasControls, fitPadding: "24px" },
  projectBar: <CanvasProjectBar />,
  Inspector: CanvasInspector,
  ActionButton: Button,
  codeMapInitiallyOpen: false,
} satisfies WorkflowCanvasPresentation;
