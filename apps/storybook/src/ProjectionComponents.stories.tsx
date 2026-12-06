import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import mapping from '@narys/projection/mapping-registry.json';
import { CanvasNodeCard } from '@narys/ui/legacy/workspace/repository-canvas/narys-repository/Components/CanvasNode';
import {
  cardKinds,
  ProjectionGlyph,
} from '@narys/ui/legacy/workspace/projection-canvas/graph';
import {
  components,
  humanize,
} from '@narys/ui/legacy/workspace/projection-canvas/presentation';
import { projectionIcons } from '@narys/ui/legacy/workspace/projection-canvas/workspace-icons';
import { useCatalogColorScheme } from '../.storybook/preview-theme';
import './golden/story.css';

const icons: Readonly<Record<string, string>> = projectionIcons;

function Components() {
  const [selected, setSelected] = useState<string>();
  const theme = useCatalogColorScheme();
  const visualRecords = Object.values(mapping.recordKinds).flatMap((record) =>
    'icon' in record && record.icon && record.projectionKind
      ? [{ ...record, icon: record.icon }]
      : [],
  );
  return (
    <main
      className="narys projection-workspace golden-atlas"
      data-look={theme === 'light' ? 'carbon' : 'graphite'}
      data-direction={theme}
      data-theme={theme}
      data-schematic
    >
      <div className="golden-atlas-header">
        <h1>Projection components</h1>
        <p>Visual references from the mapping registry</p>
      </div>
      <div className="golden-atlas-grid">
        {Object.entries(components).map(([kind, { label, tone }]) => {
          const sample = visualRecords.filter(({ projectionKind }) => projectionKind === kind);
          const distinct = new Map(
            sample.map(({ variant, icon }) => [`${variant}:${icon}`, { variant, icon }]),
          );
          if (kind === 'BoundaryReference')
            distinct.set('boundary-reference', {
              icon: mapping.projectionKinds.BoundaryReference.icon,
              variant: 'boundary-reference',
            });
          const cardKind = Object.entries(cardKinds).find(([key]) => key === kind)?.[1] ?? 'action';
          return (
            <section key={kind} aria-label={label} className="golden-atlas-group">
              <h2>{label}</h2>
              <ul>
                {[...distinct].map(([key, { icon, variant }]) => {
                  const id = `${kind}:${key}`;
                  return (
                    <li className="golden-atlas-sample" key={key} data-tone={tone}>
                      <CanvasNodeCard
                        state={{ id, title: humanize(variant), kind: cardKind, kindLabel: label }}
                        selected={selected === id}
                        focused={false}
                        located={false}
                        onSelect={() => setSelected(selected === id ? undefined : id)}
                        glyph={<ProjectionGlyph icon={icons[icon]} />}
                        handles={null}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}

const meta = {
  title: 'Narys/Components/Component Atlas',
  id: 'narys-canvas-projection-components',
  component: Components,
  tags: ['narys-catalog'],
} satisfies Meta<typeof Components>;
export default meta;
export const ComponentAtlas: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Projection components', level: 1 })).toBeVisible();
    const groups = canvas.getAllByRole('heading', { level: 2 });
    await expect(groups.map((group) => group.textContent)).toEqual(
      Object.values(components).map(({ label }) => label),
    );
    const specimens = canvas.getAllByRole('listitem');
    await expect(canvasElement.querySelectorAll('.projection-icon-mask')).toHaveLength(
      specimens.length,
    );
  },
};
