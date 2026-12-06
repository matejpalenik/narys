'use client';

import type { ReactNode } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { Button } from '../repository-canvas/narys-repository/Primitives/Button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '../repository-canvas/narys-repository/Primitives/Collapsible';
import {
  canonicalId,
  edgeEndpoints,
  type ProjectionScene,
  type SceneAction,
  type Selection,
} from './contracts';
import { edgePresentation, humanize, nodePresentation, roleLabel } from './presentation';

export interface InspectionContext {
  readonly scene: ProjectionScene;
  readonly selection: Selection;
  readonly section: string;
  readonly onSection: (value: string) => void;
}

export function Inspector({
  scene,
  selection,
  actions,
  open,
  close,
  children,
}: {
  readonly scene: ProjectionScene;
  readonly selection: Selection;
  readonly actions: readonly SceneAction[];
  readonly open: (action: SceneAction) => void;
  readonly close: () => void;
  readonly children?: ReactNode;
}) {
  const node =
    scene.kind === 'graph' && selection.kind === 'node'
      ? scene.nodes.find(({ id }) => id === selection.id)
      : undefined;
  const edge =
    scene.kind === 'graph' && selection.kind === 'edge'
      ? scene.edges.find(({ id }) => id === selection.id)
      : undefined;
  const port =
    scene.kind === 'graph' && selection.kind === 'port'
      ? scene.ports.find(({ id }) => id === selection.id)
      : undefined;
  const member =
    scene.kind === 'member-list' && selection.kind === 'member'
      ? scene.page.entries.find(({ recordId }) => recordId === selection.id)
      : undefined;
  const subject =
    node?.label ?? (edge && edgePresentation(edge).name) ?? member?.label ?? 'Semantic port';
  const type = node
    ? nodePresentation(node).label
    : edge
      ? 'Relationship'
      : port
        ? 'Semantic port'
        : member
          ? humanize(member.recordKind)
          : '';
  const visibleEndpoints =
    edge && scene.kind === 'graph'
      ? edgeEndpoints(edge, new Map(scene.ports.map((item) => [item.id, item])))
      : undefined;
  const ports =
    edge?.kind === 'control-flow' && scene.kind === 'graph'
      ? scene.ports.filter(({ id }) => id === edge.sourcePortId || id === edge.targetPortId)
      : [];

  return (
    <aside className="projection-inspector" aria-label="Inspector">
      <div className="projection-inspector-header">
        <span>Inspector</span>
        <Button size="icon-sm" variant="ghost" aria-label="Close inspector" onClick={close}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="projection-inspector-body">
        <div className="projection-inspector-subject">
          <span className="projection-kicker">{type}</span>
          <h2>{subject}</h2>
          {node?.identity === 'alias' && (
            <p>
              {humanize(node.reason)} · {humanize(node.recordKind)}
            </p>
          )}
          {node?.identity === 'primary' && node.kind === 'Summary' && (
            <p>Summary of represented software records</p>
          )}
        </div>
        {actions.map((action) => (
          <div key={action.label}>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={action.disclosureExpanded}
              onClick={() => open(action)}
            >
              {action.label}
              <ArrowUpRight aria-hidden="true" />
            </Button>
            {action.targetOnly && (
              <p className="projection-kicker">Fixture route to the callable’s recorded body.</p>
            )}
          </div>
        ))}
        {node?.identity === 'primary' && node.roles.length > 0 && (
          <section className="projection-inspector-section">
            <h3>Responsibility</h3>
            <ul>
              {node.roles.map((role) => (
                <li key={role.claimId}>
                  {roleLabel(role)} · {humanize(role.basis)}
                </li>
              ))}
            </ul>
          </section>
        )}
        {node?.identity === 'primary' && node.mode !== 'leaf' && (
          <section className="projection-inspector-section">
            <h3>Composition</h3>
            <p>
              {node.represented.kind === 'inline'
                ? node.represented.ids.length
                : node.represented.count}{' '}
              represented records
            </p>
            {node.mode === 'collapsed' && (
              <p>Interior hidden. Boundary transfers remain visible.</p>
            )}
          </section>
        )}
        {(node?.disclosures.length ?? 0) > 0 && (
          <section className="projection-inspector-section">
            <h3>Analysis gaps</h3>
            <ul>
              {node?.disclosures.map((item) => (
                <li key={`${item.reason}:${item.subjectId ?? node.id}`}>{humanize(item.reason)}</li>
              ))}
            </ul>
          </section>
        )}
        {visibleEndpoints && scene.kind === 'graph' && (
          <section className="projection-inspector-section">
            <h3>Visible endpoints</h3>
            <dl>
              <dt>From</dt>
              <dd>{scene.nodes.find(({ id }) => id === visibleEndpoints.source)?.label}</dd>
              <dt>To</dt>
              <dd>{scene.nodes.find(({ id }) => id === visibleEndpoints.target)?.label}</dd>
            </dl>
          </section>
        )}
        {edge?.kind === 'control-flow' && (
          <section className="projection-inspector-section">
            <h3>Control transfer</h3>
            <dl>
              <dt>Kind</dt>
              <dd>{humanize(edge.qualifier.transitionKind)}</dd>
              {edge.qualifier.caseExpression && (
                <>
                  <dt>Case</dt>
                  <dd>
                    <code>{edge.qualifier.caseExpression}</code>
                  </dd>
                </>
              )}
              {edge.qualifier.cleanup && (
                <>
                  <dt>Pending completion</dt>
                  <dd>
                    <code>{edge.qualifier.cleanup.token}</code>
                  </dd>
                  <dt>Completion kind</dt>
                  <dd>{humanize(edge.qualifier.cleanup.completionKind)}</dd>
                </>
              )}
              <dt>Basis</dt>
              <dd>{edge.supportBases.map(humanize).join(', ') || 'Unavailable'}</dd>
            </dl>
          </section>
        )}
        {edge?.kind === 'relation' && (
          <section className="projection-inspector-section">
            <h3>Contributions</h3>
            {edge.contributions.map((item) => {
              const witnessId =
                item.witness.kind === 'association'
                  ? item.witness.associationId
                  : item.witness.kind === 'binding'
                    ? item.witness.writtenReferenceId
                    : item.witness.recordId;
              return (
                <Collapsible key={JSON.stringify(item)}>
                  <CollapsibleTrigger variant="ghost" size="sm">
                    {humanize(item.modality)}
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <dl>
                      <dt>Canonical source</dt>
                      <dd>
                        <code>{item.sourceId}</code>
                      </dd>
                      <dt>Canonical target</dt>
                      <dd>
                        <code>{item.targetId}</code>
                      </dd>
                      <dt>Witness</dt>
                      <dd>
                        <code>{witnessId}</code>
                      </dd>
                      <dt>Support</dt>
                      <dd>{item.supportBases.map(humanize).join(', ') || 'Unavailable'}</dd>
                    </dl>
                    {item.qualifierIds.length > 0 && (
                      <ul aria-label="Qualifiers">
                        {item.qualifierIds.map((id) => (
                          <li key={id}>
                            <code>{id}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CollapsiblePanel>
                </Collapsible>
              );
            })}
          </section>
        )}
        {children}
        <Collapsible className="projection-inspector-section">
          <CollapsibleTrigger variant="ghost" size="sm">
            Projection identifiers
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <dl>
              <dt>Selection</dt>
              <dd>
                <code>{selection.id}</code>
              </dd>
              {node && (
                <>
                  <dt>Canonical record</dt>
                  <dd>
                    <code>{canonicalId(node)}</code>
                  </dd>
                </>
              )}
              {port && (
                <>
                  <dt>Port direction</dt>
                  <dd>{port.direction}</dd>
                  <dt>Ownership</dt>
                  <dd>{humanize(port.reason)}</dd>
                  <dt>Endpoint</dt>
                  <dd>
                    <code>{port.endpointId}</code>
                  </dd>
                  <dt>Transition</dt>
                  <dd>
                    <code>{port.transitionId}</code>
                  </dd>
                </>
              )}
              {edge?.kind === 'control-flow' && (
                <>
                  <dt>Transition</dt>
                  <dd>
                    <code>{edge.transitionId}</code>
                  </dd>
                  {edge.qualifier.guardId && (
                    <>
                      <dt>Guard</dt>
                      <dd>
                        <code>{edge.qualifier.guardId}</code>
                      </dd>
                    </>
                  )}
                  {ports.map((item) => (
                    <div key={item.id}>
                      <dt>{item.direction === 'out' ? 'Canonical source' : 'Canonical target'}</dt>
                      <dd>
                        <code>{item.endpointId}</code>
                      </dd>
                    </div>
                  ))}
                </>
              )}
            </dl>
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </aside>
  );
}
