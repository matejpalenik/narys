import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { Button } from "./components/ui/button";
import { ExpandableWorkflowCanvas } from "./narys-repository/Components/ExpandableWorkflowCanvas";
import { layoutSystemMap } from "./runtime-boundary-layout";
import { createZiplineFullInline, loadZiplineSnapshot } from "./zipline-full-inline";
import { ziplineSnapshot } from "./zipline-runtime-fixture";

const summary = "Open components, files, and routines in place. Use Find code or Files to jump across the canvas.";

function ZiplineFullInlineCanvas() {
  const [board, setBoard] = useState<ReturnType<typeof createZiplineFullInline>>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadZiplineSnapshot(controller.signal)
      .then(snapshot => {
        if (!controller.signal.aborted) setBoard(createZiplineFullInline(snapshot));
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the source index.");
      });
    return () => controller.abort();
  }, [attempt]);

  if (!board) return <main className="narys schematic-specimen">
    {error ? <div role="alert"><p>{error}</p><Button variant="outline" onClick={() => {
      setError(undefined);
      setAttempt(current => current + 1);
    }}>Retry loading source</Button></div> : <p role="status">Loading the pinned Zipline source index…</p>}
  </main>;

  return <ExpandableWorkflowCanvas snapshot={ziplineSnapshot} title="Zipline architecture" section="Repository overview"
    summary={{ before: summary, after: summary }} workflow={() => board.flow} canvasLayout={layoutSystemMap}
    repositoryIndex={board.repositoryIndex} sourceNavigation={board.navigation} codeMap />;
}

const meta = {
  title: "Narys/Archive (deprecated)/Architecture canvas/Zipline",
  component: ZiplineFullInlineCanvas,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof ZiplineFullInlineCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullInlineSource: Story = { name: "Full repository · Source structure" };
