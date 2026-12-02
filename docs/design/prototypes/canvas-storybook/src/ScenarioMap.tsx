import { ArrowDown } from "lucide-react";
import { CodeSymbolCard, type CodeSymbol } from "./CodeSymbolCard";
import type { ArchitectureChange } from "./architecture-visuals";
import { Button } from "./components/ui/button";
import type { FlowInspection } from "./Workspace";

/** Names a code card and the observation it opens. */
interface ScenarioStep {
  readonly id: string;
  readonly symbol: CodeSymbol;
  readonly change?: ArchitectureChange;
}

/** Connects the entry step to one outcome under a named condition. */
interface ScenarioPath {
  readonly id: string;
  readonly label: string;
  readonly step: ScenarioStep;
}

/** Describes the paths shown for one revision of a focused scenario. */
export interface ScenarioDiagram {
  readonly label: string;
  readonly input: string;
  readonly output: string;
  readonly summary: string;
  readonly entry: ScenarioStep;
  readonly paths: readonly [ScenarioPath] | readonly [ScenarioPath, ScenarioPath];
}

/** Shows a linear path or two conditional outcomes with inspectable source. */
export function ScenarioMap({ diagram, panelVisible, inspection }: {
  readonly diagram: ScenarioDiagram;
  readonly panelVisible: boolean;
  readonly inspection: FlowInspection;
}) {
  function stepCard(step: ScenarioStep) {
    return <CodeSymbolCard symbol={step.symbol} change={step.change}
      controlId={`observation-${step.id}`} selected={inspection.selected === step.id}
      onInspect={() => inspection.onSelect(step.id)} />;
  }

  return <section className="scope-map scenario-map" aria-label={diagram.label} data-inspector={panelVisible}>
    <div className="scenario-content">
      <dl className="scenario-boundary" aria-label="Component boundary">
        <div><dt>Input</dt><dd>{diagram.input}</dd></div>
        <div><dt>Output</dt><dd>{diagram.output}</dd></div>
      </dl>
      <p className="scenario-summary" role="status">{diagram.summary}</p>
      <div className="scenario-entry">{stepCard(diagram.entry)}</div>
      <ul className="scenario-paths" aria-label="Outcomes" data-branching={diagram.paths.length === 2 || undefined}>
        {diagram.paths.map(path => <li className="scenario-path" key={path.id}>
          <div className="scenario-connection">
            <Button variant="ghost" size="sm" type="button" className="scenario-condition"
              data-map-control={`observation-${path.id}`} aria-label={`Inspect ${path.label}`}
              aria-pressed={inspection.selected === path.id} onClick={() => inspection.onSelect(path.id)}>
              {path.label}
            </Button>
            <ArrowDown aria-hidden="true" />
          </div>
          {stepCard(path.step)}
        </li>)}
      </ul>
    </div>
  </section>;
}
