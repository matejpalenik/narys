import {
  ArchitectureOverviewCanvas,
  type ReadOverview,
} from '@narys/ui/components/architecture-overview';
import { Button } from '@narys/ui/components/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@narys/ui/components/select';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useCallback, useEffect, useState } from 'react';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, within, userEvent, waitFor } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';

const endpoint = import.meta.env.NARYS_CONNECTED_TEST
  ? '/__narys/live-overview'
  : '/__narys/overview';
const headers = { 'x-narys-preview': '1' };

function Explorer() {
  const scheme = useCatalogColorScheme();
  const [sources, setSources] = useState<string[]>();
  const [index, setIndex] = useState('0');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function catalog() {
      if (!import.meta.env.DEV) return [];
      const response = await fetch(endpoint, { headers, signal });
      if (!response.ok) return [];
      const names: unknown = await response.json();
      return Array.isArray(names) && names.every((name) => typeof name === 'string') ? names : [];
    }
    void catalog()
      .then((names) => {
        if (!signal.aborted) setSources(names);
      })
      .catch(() => {
        if (!signal.aborted) setSources([]);
      });
    return () => controller.abort();
  }, [attempt]);
  const read = useCallback<ReadOverview>(
    async ({ scope, snapshotId, cursor }, signal) => {
      const params = new URLSearchParams({ index, scope: scope.kind });
      if ('anchorId' in scope) params.set('anchor', scope.anchorId);
      if (snapshotId) params.set('snapshot', snapshotId);
      if (cursor) params.set('cursor', cursor);
      const response = await fetch(endpoint + '?' + params, { headers, signal });
      if (!response.ok) throw Error('Unavailable overview');
      return response.json();
    },
    [index],
  );
  return (
    <main className="h-dvh bg-background text-foreground">
      {sources?.length ? (
        <ArchitectureOverviewCanvas
          key={index}
          colorScheme={scheme}
          read={read}
          selector={
            <Select
              value={index}
              onValueChange={(value) => {
                if (value !== null) setIndex(value);
              }}
            >
              <SelectTrigger aria-label="Repository snapshot" className="max-w-56 font-semibold">
                <SelectValue>{sources[Number(index)]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {sources.map((source, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {source}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ) : (
        <div className="mx-auto flex h-full max-w-md flex-col items-start justify-center gap-3 p-6">
          <h1 className="font-heading text-xl font-semibold">Architecture overview</h1>
          {sources ? (
            <>
              <p role="status" className="text-sm text-muted-foreground">
                No snapshots connected. Start local Storybook with{' '}
                <code className="[overflow-wrap:anywhere]">NARYS_STORYBOOK_SIR</code> set to the
                paths of approved snapshot exports.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setSources(undefined);
                  setAttempt((i) => i + 1);
                }}
              >
                Check again
              </Button>
            </>
          ) : (
            <p role="status">Connecting…</p>
          )}
        </div>
      )}
    </main>
  );
}

const meta = {
  title: 'Narys/Journeys/Architecture overview',
  component: Explorer,
  tags: ['narys-catalog'],
} satisfies Meta<typeof Explorer>;
export default meta;
export const Explore: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    if (!import.meta.env.NARYS_CATALOG_TEST) return;
    const canvas = within(canvasElement);
    if (import.meta.env.NARYS_CONNECTED_TEST) {
      await expect(
        await canvas.findByRole('combobox', { name: 'Repository snapshot' }, { timeout: 5000 }),
      ).toBeVisible();
      const modules = await canvas.findByRole('button', { name: 'Modules' }, { timeout: 20000 });
      await userEvent.click(modules);
      const buttons = await canvas.findAllByRole('button', { name: /^Inspect / });
      const [first] = buttons;
      if (!first) throw Error('Missing source module');
      const rightEdge = () =>
        Math.max(...buttons.map((button) => button.getBoundingClientRect().right));
      await waitFor(() => expect(first.getBoundingClientRect().width).toBeGreaterThan(0));
      const right = rightEdge();
      first.focus();
      await userEvent.keyboard('{Enter}');
      const inspector = await canvas.findByRole('complementary', { name: 'Selection' });
      if (canvasElement.clientWidth >= 880) {
        await expect(rightEdge()).toBeCloseTo(right, 0);
        await expect(rightEdge()).toBeLessThanOrEqual(inspector.getBoundingClientRect().left);
      }
      const title = within(inspector).getByRole('heading', { level: 2 }).textContent;
      await expect(title).toBeTruthy();
      await userEvent.click(
        within(inspector).getByRole('button', { name: 'View module references' }),
      );
      await expect(await canvas.findByRole('heading', { name: 'Module references' })).toBeVisible();
      await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
      const restored = await canvas.findByRole('complementary', { name: 'Selection' });
      await expect(within(restored).getByRole('heading', { level: 2 })).toHaveTextContent(
        title ?? '',
      );
      await userEvent.click(within(restored).getByRole('button', { name: 'Close inspector' }));
      await waitFor(() => expect(canvas.queryByRole('complementary')).not.toBeInTheDocument());
      await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
      return;
    }
    const trigger = await canvas.findByRole('button', { name: 'Check again' });
    await expect(trigger).toBeVisible();
    const result = await createAgent().act({ steps: [{ ref: 'Check again', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(await canvas.findByRole('button', { name: 'Check again' })).toBeVisible();
  },
};
