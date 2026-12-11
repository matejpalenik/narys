import { useRepositoryIntl } from '../repository-intl';
import { ArrowRight } from 'lucide-react';
import { Button } from '../Primitives/Button';

export interface CanvasSourceLink {
  readonly target: string;
  readonly label: string;
}

export function CanvasRelatedSources({
  links,
  onNavigate,
}: {
  readonly links: readonly CanvasSourceLink[];
  readonly onNavigate: (id: string) => void;
}) {
  const { t, term } = useRepositoryIntl();
  if (!links.length) return null;
  const uniqueLinks = [...new Map(links.map((link) => [link.target, link])).values()];
  return (
    <section className="detail-section source-navigation-links">
      <h3>{t('related')}</h3>
      {uniqueLinks.map((link) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          key={link.target}
          data-handoff-control={`source-${link.target}`}
          onClick={() => onNavigate(link.target)}
        >
          {term(link.label)}
          <ArrowRight size={14} aria-hidden="true" />
        </Button>
      ))}
    </section>
  );
}
