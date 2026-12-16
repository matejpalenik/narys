import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { callerViews } from '../../fixtures/projection/callers';
import { inventoryCalls } from '../../fixtures/projection/callers.generated';
import { InvestigationMap } from './investigation-map';

const views = callerViews(inventoryCalls);
const primary = inventoryCalls.results.toSorted((a, b) => b.callers.length - a.callers.length)[0];
const initial = inventoryCalls.sources.find(
  ({ binding }) => binding.target.node.primaryId === primary?.targetId,
)?.binding.target.node.id;
if (!initial) throw Error('Missing initial caller selection.');
const overview = {
  title: 'Review inventory rules',
  hint: 'Inspect a function to see who calls it.',
  open: [],
  data: views.data,
};
function InventoryMap() {
  return (
    <InvestigationMap title="Inventory" views={views} overview={overview} initial={initial!} />
  );
}
const meta = {
  title: 'Narys/Journeys/Direct callers',
  component: InventoryMap,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof InventoryMap>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Inventory: Story = {
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await expect(await view.findByText('Show callers')).toBeVisible();
    await expect(await view.findByText('Lines 1–3')).toBeVisible();
  },
};

export const MultipleSites: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string) =>
      userEvent.click(await view.findByRole('button', { name }));
    await press('Highlight on map');
    await view.findByText('2 direct callers of canMove · 3 call sites');
    await press('receive orders.ts:5');
    await view.findByText('Line 5');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'allowed(false)',
    );
    await press('Show callers');
    await view.findByText('Direct callers of canMove');
    await expect(view.queryByText('audit')).toBeNull();
    await expect(view.getByText('2 calls')).toBeVisible();
    await view.findByText('Line 5');
    await press('Call 1 orders.ts:4');
    await view.findByText('Line 4');
    await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(
      'allowed(true)',
    );
    await press('Inspect ship in orders.ts');
    await view.findByText('Line 9');
    await press('Back to system');
    await view.findByText('Line 5');
    await userEvent.keyboard('{Escape}');
    await press('Inspect canMove in audit.ts');
    await press('Show callers');
    await expect(await view.findByText('audit')).toBeVisible();
    await expect(view.queryByText('ship')).toBeNull();
    await press('Back to system');
    await press('Inspect receive in orders.ts');
    await press('Show callers');
    await expect(await view.findByText(/No known direct callers/)).toBeVisible();
  },
};
