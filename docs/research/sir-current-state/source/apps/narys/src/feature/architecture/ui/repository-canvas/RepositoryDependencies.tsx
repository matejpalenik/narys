import { ArrowDownLeft, ArrowUpRight, ChevronRight } from 'lucide-react';
import { Button } from '../../../../ui/primitives/button';
import type { PostHogFlowDiagram } from './flow-diagram';

interface RepositoryDependenciesProps {
  readonly diagram: PostHogFlowDiagram;
  readonly selected: string;
  readonly onInspect: (id: string) => void;
}

export function RepositoryDependencies({
  diagram,
  selected,
  onInspect,
}: RepositoryDependenciesProps) {
  const nodes = new Map(diagram.states.map((node) => [node.id, node]));
  const incoming = diagram.transitions.filter(
    (edge) => edge.to === selected && edge.from !== selected,
  );
  const outgoing = diagram.transitions.filter(
    (edge) => edge.from === selected && edge.to !== selected,
  );
  const groups = [
    { title: 'Incoming', Icon: ArrowDownLeft, edges: incoming, opposite: 'from' },
    { title: 'Outgoing', Icon: ArrowUpRight, edges: outgoing, opposite: 'to' },
  ] as const;
  if (!incoming.length && !outgoing.length) return null;

  return (
    <section className="repository-dependencies" aria-label="Direct dependencies">
      <h3>Direct dependencies</h3>
      <div className="repository-dependency-groups">
        {groups
          .filter((group) => group.edges.length)
          .map(({ title, Icon, edges, opposite }) => (
            <div key={title}>
              <h4>
                <Icon size={13} aria-hidden="true" />
                {title}
              </h4>
              <ul>
                {edges.map((edge) => {
                  const node = nodes.get(edge[opposite]);
                  if (!node) return null;
                  return (
                    <li key={JSON.stringify([edge.from, edge.to, edge.label])}>
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => onInspect(node.id)}
                        aria-label={`Inspect ${node.title} · ${title}${edge.label ? ` · ${edge.label}` : ''}`}
                      >
                        <span>
                          <strong>{node.title}</strong>
                          {edge.label && <small>{edge.label}</small>}
                        </span>
                        <ChevronRight size={14} aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </div>
    </section>
  );
}
