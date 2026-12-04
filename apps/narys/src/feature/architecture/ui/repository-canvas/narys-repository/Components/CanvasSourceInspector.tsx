import { useRepositoryIntl } from '../repository-intl';
import { Tabs, TabsList, TabsPanel, TabsTab } from '../Primitives/Tabs';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { EvidencePanel } from '../../../evidence-panel';
import type { FlowState } from '../../flow-diagram';
import { Button } from '../Primitives/Button';
import { CanvasRelatedSources, type CanvasSourceLink } from './CanvasRelatedSources';
import { CanvasSourceEvidence } from './CanvasSourceEvidence';

export interface CanvasInspectorProps {
  readonly evidence: FlowState;
  readonly links: readonly CanvasSourceLink[];
  readonly onNavigate: (id: string) => void;
  readonly onDismiss: () => void;
  readonly loading?: boolean | undefined;
}

export function CanvasSourceInspector({
  evidence,
  links,
  revision,
  dependencies,
  onNavigate,
  onDismiss,
  loading,
  relationshipOptions,
}: CanvasInspectorProps & {
  readonly revision?: string | undefined;
  readonly dependencies?: ReactNode | undefined;
  readonly relationshipOptions?: ReactNode;
}) {
  const { t } = useRepositoryIntl();
  const relatedSources = <CanvasRelatedSources links={links} onNavigate={onNavigate} />;
  const [first, ...others] = evidence.sources;
  const source = loading ? (
    <p role="status">Checking this observation…</p>
  ) : (
    <CanvasSourceEvidence
      key={`${revision}-${evidence.id}`}
      revision={revision}
      evidence={
        first
          ? { kind: 'available', excerpts: [first, ...others], expanded: true }
          : { kind: 'unavailable', reason: 'Evidence is unavailable in this revision.' }
      }
    />
  );

  return (
    <EvidencePanel
      title={evidence.title}
      titleRef={(element) => {
        if (element) element.dataset.workflowInspector = '';
      }}
      leading={
        <>
          <span className="inspector-category">
            {t(revision ? 'sourcePinned' : 'sourceIllustrative')}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            className="dismiss"
            type="button"
            aria-label={t('sourceClose')}
            onClick={onDismiss}
          >
            <X size={17} aria-hidden="true" />
          </Button>
        </>
      }
    >
      {relationshipOptions}
      <div className="detail-section">
        <p>{evidence.detail}</p>
      </div>
      {dependencies ? (
        <Tabs
          key={evidence.id}
          defaultValue="dependencies"
          activation="automatic"
          className="repository-inspection-tabs"
        >
          <TabsList aria-label={t('sourceDetails')}>
            <TabsTab value="dependencies">{t('sourceDependencies')}</TabsTab>
            <TabsTab value="source">{t('sourceTab')}</TabsTab>
          </TabsList>
          <TabsPanel value="dependencies">
            {dependencies}
            {relatedSources}
          </TabsPanel>
          <TabsPanel value="source">{source}</TabsPanel>
        </Tabs>
      ) : (
        <>
          {relatedSources}
          {source}
        </>
      )}
    </EvidencePanel>
  );
}
