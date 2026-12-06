import { useRepositoryIntl } from '../repository-intl';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../Primitives/Collapsible';
import { Braces, ChevronDown, ExternalLink } from 'lucide-react';
import type { EvidencePresentation } from '../../../evidence-panel';
import { Link } from '../Primitives/Link';

export function CanvasSourceEvidence({
  evidence,
  revision,
}: {
  readonly evidence: EvidencePresentation;
  readonly revision?: string | undefined;
}) {
  const { t, intl } = useRepositoryIntl();
  if (evidence.kind === 'unavailable') {
    return revision ? (
      <div className="detail-section" aria-label={t('sourceEvidence')}>
        <h3>{t('sourceUnavailable')}</h3>
        <p>{evidence.reason}</p>
        <code dir="ltr" translate="no">
          {revision}
        </code>
      </div>
    ) : null;
  }
  if (!revision) {
    const [excerpt] = evidence.excerpts;
    if (!excerpt) return null;
    return (
      <div className="detail-section source-excerpts">
        <code dir="ltr" translate="no">
          {excerpt.path}
        </code>
        <pre dir="ltr" translate="no" tabIndex={0} aria-label={t('sourceExcerpt')}>
          {excerpt.code}
        </pre>
      </div>
    );
  }

  return (
    <Collapsible className="evidence-disclosure" defaultOpen={evidence.expanded ?? false}>
      <CollapsibleTrigger variant="ghost" className="evidence-trigger" type="button">
        <Braces size={16} aria-hidden="true" />
        <span>
          {intl.formatMessage(
            { id: 'sourceInspectAt' },
            {
              revision,
              code: (chunks) => (
                <code dir="ltr" translate="no">
                  {chunks}
                </code>
              ),
            },
          )}
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="source-excerpts">
          {evidence.excerpts.map(({ label, path, range, href, code }) => {
            const reference = range ? `${path} · ${range}` : path;
            return (
              <div key={`${label ?? ''}/${reference}`}>
                {label && <p>{label}</p>}
                {href ? (
                  <Link
                    className="inspector-reference"
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <code dir="ltr" translate="no">
                      {reference}
                    </code>
                    <ExternalLink size={13} aria-hidden="true" />
                  </Link>
                ) : (
                  <code dir="ltr" translate="no">
                    {reference}
                  </code>
                )}
                <pre dir="ltr" translate="no" tabIndex={0} aria-label={t('sourceExcerpt')}>
                  {code}
                </pre>
              </div>
            );
          })}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
