import { useRepositoryIntl } from '../repository-intl';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { Button } from '../Primitives/Button';

export type CanvasActionButton = ComponentType<{
  readonly type: 'button';
  readonly variant: 'outline';
  readonly size: 'sm';
  readonly className?: string | undefined;
  readonly children: ReactNode;
  readonly onClick: () => void;
}>;

export function CanvasNavigationActions({
  onClear,
  back,
  follow,
  ActionButton = Button,
}: {
  readonly onClear?: (() => void) | undefined;
  readonly back?: { readonly label: string; readonly onClick: () => void } | undefined;
  readonly follow?:
    { readonly id: string; readonly label: string; readonly onClick: () => void } | undefined;
  readonly ActionButton?: CanvasActionButton | undefined;
}) {
  const { t, term } = useRepositoryIntl();
  return (
    <>
      {onClear && (
        <ActionButton type="button" variant="outline" size="sm" onClick={onClear}>
          {t('clearFocus')}
        </ActionButton>
      )}
      {back && (
        <ActionButton
          type="button"
          variant="outline"
          size="sm"
          className="workflow-back"
          aria-label={t('backTo', { title: back.label })}
          onClick={back.onClick}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {t('back')}
        </ActionButton>
      )}
      {follow && (
        <ActionButton
          type="button"
          variant="outline"
          size="sm"
          className="workflow-follow"
          data-handoff-control={`path-${follow.id}`}
          onClick={follow.onClick}
        >
          {term(follow.label)}
          <ArrowRight size={14} aria-hidden="true" />
        </ActionButton>
      )}
    </>
  );
}
