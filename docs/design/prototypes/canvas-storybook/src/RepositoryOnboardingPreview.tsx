import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FolderGit2, GitBranch, Layers3 } from "lucide-react";
import { WorkspaceProjectBar } from "../../../../../apps/narys/src/feature/architecture/ui/workspace-project-bar";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../../../../apps/narys/src/ui/primitives/card";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ExpandableCodeMap } from "./narys-repository/Components/ExpandableCodeMap";
import type { RepositoryIndex } from "./narys-repository/Components/RepositoryFileIndex";
import "./repository-onboarding-preview.css";

type OnboardingPhase = "confirm" | "indexing" | "files";

interface RepositoryOnboardingPreviewProps {
  readonly snapshot: { readonly repository: string; readonly revision: string; readonly url: string };
  readonly branch: string;
  readonly repositoryIndex: RepositoryIndex;
  readonly initialPhase: OnboardingPhase;
}

const emptyExpansion = new Set<string>();
const ignore = () => undefined;
const simulatedIndexingTime = 8000;

/** Rehearses the setup and return journey using the Full Repository fixture. */
export function RepositoryOnboardingPreview({ snapshot, branch, repositoryIndex, initialPhase }: RepositoryOnboardingPreviewProps) {
  const [phase, setPhase] = useState(initialPhase);
  const [away, setAway] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const confirmed = phase !== "confirm";
  const filesReady = phase === "files";
  const revision = snapshot.revision.slice(0, 7);
  const title = away ? "Workspaces" : !confirmed ? "Confirm repository" : filesReady ? "Analyzing architecture" : "Indexing repository";
  const description = away ? undefined : !confirmed
    ? "Build an architecture map of the entire repository."
    : filesReady
      ? "Browse the pinned files in the Code map while Narys analyzes the architecture."
      : "You can leave this workspace and return while Narys indexes the repository.";

  useEffect(() => {
    if (initialPhase !== "confirm" || phase !== "indexing") return;
    const timer = window.setTimeout(() => setPhase("files"), simulatedIndexingTime);
    return () => window.clearTimeout(timer);
  }, [initialPhase, phase]);

  useLayoutEffect(() => {
    if (!focusHeading.current) return;
    heading.current?.focus({ preventScroll: true });
    focusHeading.current = false;
  }, [away, phase]);

  function navigateWorkspace(leave: boolean) {
    focusHeading.current = true;
    setAway(leave);
  }

  const card = (
    <Card className="repository-onboarding-card">
      <CardHeader>
        <div className="repository-onboarding-symbol" aria-hidden="true">
          {away || !confirmed ? <FolderGit2 size={21} /> : <Layers3 size={21} />}
        </div>
        <CardTitle>
          <h1 id="repository-onboarding-title" tabIndex={-1} ref={heading}>{title}</h1>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {away ? (
          <Button type="button" variant="outline" className="repository-onboarding-entry"
            aria-label={`Open workspace for ${snapshot.repository}`} onClick={() => navigateWorkspace(false)}>
            <FolderGit2 size={16} aria-hidden="true" />
            <span>
              <strong>{snapshot.repository}</strong>
              <small>{branch} · {revision}</small>
            </span>
            <Badge variant={filesReady ? "secondary" : "outline"}>{filesReady ? "Files ready" : "Indexing"}</Badge>
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        ) : (
          <dl className="repository-onboarding-details">
            {!confirmed ? <>
              <div><dt>Repository</dt><dd>{snapshot.repository}</dd></div>
              <div><dt>Tracked branch</dt><dd><GitBranch size={14} aria-hidden="true" /><code>{branch}</code></dd></div>
            </> : <>
              <div><dt>Files</dt><dd>{filesReady
                ? <Badge variant="secondary"><Check size={13} aria-hidden="true" /> Ready</Badge>
                : <Badge variant="outline">Indexing</Badge>}</dd></div>
              <div><dt>Components</dt><dd><Badge variant="outline">{filesReady ? "Analyzing" : "Waiting for index"}</Badge></dd></div>
            </>}
          </dl>
        )}
      </CardContent>
      {!confirmed && (
        <CardFooter>
          <Button type="button" onClick={() => {
            focusHeading.current = true;
            setPhase("indexing");
          }}>Build architecture map <ArrowRight size={16} aria-hidden="true" /></Button>
        </CardFooter>
      )}
    </Card>
  );

  return (
    <main className="narys posthog-review repository-onboarding" data-direction="light" data-look="carbon" data-schematic
      aria-labelledby="repository-onboarding-title">
      <WorkspaceProjectBar repository={away ? undefined : snapshot.repository} branch={confirmed && !away ? branch : undefined}
        actions={confirmed && !away && <>
          <Button type="button" variant="ghost" size="sm" onClick={() => navigateWorkspace(true)}>
            <ArrowLeft size={15} aria-hidden="true" /> Workspaces
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={snapshot.url} target="_blank" rel="noreferrer">Source at {revision}</a>
          </Button>
        </>} />
      <p className="sr-only" role="status">{filesReady ? `Files are ready at ${revision}. Analyzing architecture.` : ""}</p>
      {away ? <div className="stage posthog-stage repository-onboarding-stage">{card}</div> : (
        <div className="expandable-with-code-map">
          <ExpandableCodeMap states={[]} expanded={emptyExpansion} onToggle={ignore} onLocate={ignore}
            inventoryOnly repository={filesReady ? repositoryIndex : undefined} />
          <div className="stage posthog-stage repository-onboarding-stage">{card}</div>
        </div>
      )}
    </main>
  );
}
