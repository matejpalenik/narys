import { ArrowDownLeft, ArrowRight, ArrowUpRight, Boxes, FolderGit2, FolderTree, Search } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import type { ExpandableState } from "../expandable-flow";
import { narysRepositoryCanvas, narysRepositoryIndex, narysRepositorySnapshot } from "../narys-repository-fixture";
import { SourceExcerpts } from "./SourceExcerpts";
import { Badge } from "./ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "./ui/breadcrumb";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { ScrollArea } from "./ui/scroll-area";
import { Separator } from "./ui/separator";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "./ui/sidebar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import nativeTheme from "./theme.css?inline";

type RepositoryView = "components" | "files";
type SelectComponent = (id: string) => void;

const views = [
  { id: "components", label: "Components", icon: Boxes },
  { id: "files", label: "Files", icon: FolderTree },
] as const;
const workflow = narysRepositoryCanvas.workflow();
const overview = narysRepositoryCanvas.canvasLayout(workflow, new Set(), "Narys repository").diagram;
const navigation = narysRepositoryCanvas.sourceNavigation;
const snapshot = narysRepositorySnapshot;

function RepositorySidebar({ view, onChange }: {
  view: RepositoryView;
  onChange: (view: RepositoryView) => void;
}) {
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" aria-label="Narys on GitHub" render={<a href={snapshot.url} />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <FolderGit2 className="size-4" />
              </div>
              <span className="truncate font-medium">Narys</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Repository</SidebarGroupLabel>
          <SidebarGroupContent>
            <nav aria-label="Repository views">
              <SidebarMenu>
                {views.map(({ id, label, icon: Icon }) => (
                  <SidebarMenuItem key={id}>
                    <SidebarMenuButton isActive={view === id} aria-current={view === id ? "page" : undefined}
                      aria-label={label} onClick={() => { onChange(id); setOpenMobile(false); }}>
                      <Icon /><span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

function FilterInput({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <InputGroup>
      <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
      <InputGroupInput type="search" aria-label={label} placeholder={label} value={value}
        onChange={event => onChange(event.currentTarget.value)} />
    </InputGroup>
  );
}

function NoResults({ title }: { title: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>Try a different search.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function Components({ selectedId, onSelect }: { selectedId: string; onSelect: SelectComponent }) {
  const [query, setQuery] = useState("");
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const results = workflow.states.filter(({ title, kindLabel }) =>
    `${title} ${kindLabel ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const path = navigation.pathTo(selectedId);
  const selected = path.at(-1) ?? workflow.states[0];
  const activeSection = path[0]?.id;

  function inspect(id: string) {
    onSelect(id);
    detailHeading.current?.focus();
  }

  return (
    <div className="grid items-start gap-4 @xl/repository:grid-cols-2">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle><h2>System components</h2></CardTitle>
          <CardDescription>{results.length} of {workflow.states.length} top-level components</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <FilterInput label="Search components" value={query} onChange={setQuery} />
          {results.length === 0 ? <NoResults title="No components found" /> : (
            <div className="overflow-hidden rounded-lg border">
              <Table aria-label="System components" className="table-fixed">
                <TableHeader>
                  <TableRow><TableHead>Component</TableHead><TableHead>Type</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {results.map(node => (
                    <TableRow key={node.id} data-state={activeSection === node.id ? "selected" : undefined}>
                      <TableCell className="whitespace-normal">
                        <Button variant="link" aria-current={activeSection === node.id ? "true" : undefined}
                          className="h-auto justify-start whitespace-normal p-0 text-left"
                          onClick={() => inspect(node.id)}>{node.title}</Button>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <Badge variant="outline" className="h-auto max-w-full whitespace-normal">{node.kindLabel}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Card className="min-w-0" aria-label="Component details">
        <CardHeader>
          {path.length > 1 && <Breadcrumb>
            <BreadcrumbList>
              {path.slice(0, -1).map(ancestor => (
                <BreadcrumbItem key={ancestor.id}>
                  <Button variant="link" className="h-auto p-0" onClick={() => inspect(ancestor.id)}>{ancestor.title}</Button>
                  <span aria-hidden="true">/</span>
                </BreadcrumbItem>
              ))}
              <BreadcrumbItem><BreadcrumbPage>{selected.kindLabel}</BreadcrumbPage></BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>}
          <CardTitle><h2 ref={detailHeading} tabIndex={-1}>{selected.title}</h2></CardTitle>
          <CardDescription>{selected.detail}</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="dependencies">
            <TabsList aria-label="Component information">
              <TabsTrigger value="dependencies">Dependencies</TabsTrigger>
              <TabsTrigger value="source">Source</TabsTrigger>
            </TabsList>
            <TabsContent value="dependencies">
              <ComponentDependencies selected={selected} topLevel={path.length === 1} onSelect={inspect} />
            </TabsContent>
            <TabsContent value="source"><SourceExcerpts excerpts={selected.sources} /></TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

function ComponentDependencies({ selected, topLevel, onSelect }: {
  selected: ExpandableState;
  topLevel: boolean;
  onSelect: SelectComponent;
}) {
  const projected = overview.transitions.filter(edge => edge.from === selected.id || edge.to === selected.id);
  const links = topLevel ? projected.map(edge => ({
    target: edge.from === selected.id ? edge.to : edge.from,
    label: edge.label ?? "Dependency",
    direction: edge.from === selected.id ? "Outgoing" : "Incoming",
  })) : (navigation.links.get(selected.id) ?? []).map(link => ({ ...link, direction: undefined }));
  const step = navigation.pathTo(selected.id).at(-2);
  const transitions = step?.body?.transitions.filter(edge => edge.from === selected.id) ?? [];
  const children = selected.body?.states ?? [];

  return (
    <div className="grid gap-4 pt-2">
      {links.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <Table aria-label="Component dependencies">
            <TableHeader>
              <TableRow><TableHead>Related component</TableHead><TableHead>Relationship</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {links.map(({ target, label, direction }) => {
                const title = navigation.pathTo(target).at(-1)?.title ?? target;
                const Icon = direction === "Incoming" ? ArrowDownLeft : ArrowUpRight;
                return (
                  <TableRow key={`${target}-${direction}-${label}`}>
                    <TableCell className="whitespace-normal">
                      <Button variant="link" className="h-auto justify-start whitespace-normal p-0 text-left"
                        aria-label={`Inspect ${title}`} onClick={() => onSelect(target)}>{title}</Button>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="flex items-start gap-1.5">
                        {direction && <Icon aria-label={direction} className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
                        {label}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {children.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium">Contains</h3>
          <ul>
            {children.map(child => <li key={child.id}>
              <Button variant="ghost" className="w-full justify-between px-0"
                onClick={() => onSelect(child.id)}>{child.title}<ArrowRight /></Button>
            </li>)}
          </ul>
        </div>
      )}
      {transitions.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium">Next steps</h3>
          <ul>
            {transitions.map(({ to, label }) => <li key={`${to}-${label}`}>
              <Button variant="link" className="h-auto whitespace-normal p-0 text-left" onClick={() => onSelect(to)}>
                {navigation.pathTo(to).at(-1)?.title}{label ? ` (${label})` : ""}
              </Button>
            </li>)}
          </ul>
        </div>
      )}
      {links.length + children.length + transitions.length === 0 && (
        <p className="text-sm text-muted-foreground">No dependencies in this snapshot.</p>
      )}
    </div>
  );
}

function Files() {
  const [query, setQuery] = useState("");
  const results = narysRepositoryIndex.paths.filter(path => path.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Tracked files</h2></CardTitle>
        <CardDescription>{results.length} of {narysRepositoryIndex.paths.length} files in the snapshot</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FilterInput label="Search files" value={query} onChange={setQuery} />
        {results.length === 0 ? <NoResults title="No files found" /> : (
          <ScrollArea className="h-[55vh] rounded-lg border">
            <Table aria-label="Tracked files">
              <TableHeader><TableRow><TableHead>Path</TableHead></TableRow></TableHeader>
              <TableBody>
                {results.map(path => (
                  <TableRow key={path}>
                    <TableCell className="whitespace-normal">
                      <Button variant="link" className="h-auto whitespace-normal p-0 text-left font-mono text-xs break-all"
                        render={<a href={narysRepositoryIndex.sourceRoot + path.split("/").map(encodeURIComponent).join("/")}
                          target="_blank" rel="noreferrer" />}>{path}<ArrowUpRight /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}

export function NativeRepositoryWorkspace() {
  const [view, setView] = useState<RepositoryView>("components");
  const [selectedId, setSelectedId] = useState("server");

  return (
    <>
      <style data-native-shadcn-theme>{nativeTheme}</style>
      <SidebarProvider style={{ "--sidebar-width": "12rem" } as CSSProperties}>
        <RepositorySidebar view={view} onChange={setView} />
        <SidebarInset className="min-w-0">
          <header className="flex min-h-12 items-center gap-2 border-b px-4">
            <SidebarTrigger aria-label="Toggle repository sidebar" />
            <Separator orientation="vertical" className="data-vertical:h-4" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList>
                <BreadcrumbItem className="hidden sm:inline-flex">Narys</BreadcrumbItem>
                <BreadcrumbSeparator className="hidden sm:block" />
                <BreadcrumbItem><BreadcrumbPage>{views.find(item => item.id === view)?.label}</BreadcrumbPage></BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            <Button size="sm" variant="outline" className="ml-auto" aria-label={`Open source snapshot ${snapshot.revision.slice(0, 7)} on GitHub`}
              render={<a href={snapshot.url} target="_blank" rel="noreferrer" />}>
              <span className="font-mono">{snapshot.revision.slice(0, 7)}</span><ArrowUpRight />
            </Button>
          </header>
          <div className="@container/repository mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 sm:p-6">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight">{view === "components" ? "Repository architecture" : "Repository files"}</h1>
              <p className="text-sm text-muted-foreground">{view === "components"
                ? "Browse system components, follow dependencies, and inspect source."
                : "Find a tracked file in the pinned repository snapshot."}</p>
            </div>
            {view === "components" ? <Components selectedId={selectedId} onSelect={setSelectedId} /> : <Files />}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </>
  );
}
