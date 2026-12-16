import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { InvestigationScene } from '../../fixtures/projection/callers';
import { sqlViews } from '../../fixtures/projection/sql-access';
import { warehouseAccess } from '../../fixtures/projection/sql-access.generated';
import { workflowViews } from '../../fixtures/projection/workflow-access';
import { warehouseWorkflows } from '../../fixtures/projection/workflow-access.generated';
import { InvestigationMap } from './investigation-map';

const views = sqlViews(
  warehouseAccess,
  import.meta.glob<string>('./src/**/*.ts', {
    base: '../../fixtures/warehouse',
    eager: true,
    query: '?raw',
    import: 'default',
  }),
);
const overview: InvestigationScene = {
  title: 'Explore data access',
  hint: 'Select a table to see its possible reads and writes, or a statement to inspect its source.',
  data: views.data,
  open: [],
};
function AccessMap() {
  return (
    <InvestigationMap
      title="Warehouse"
      views={views}
      overview={overview}
      initial={views.initial.id}
      access={views}
    />
  );
}

const meta = {
  title: 'Narys/Journeys/SQL access',
  component: AccessMap,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AccessMap>;
export default meta;
type Story = StoryObj<typeof meta>;

const workflows = workflowViews(warehouseWorkflows);
export const WarehouseWorkflow: Story = {
  render: () => (
    <InvestigationMap
      title="Warehouse"
      views={views}
      overview={workflows.initial}
      workflowAccess={workflows}
    />
  ),
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByRole('button', { name: 'stock SELECT' })).toBeVisible();
    await expect(await view.findByRole('button', { name: 'stock UPDATE' })).toBeVisible();
    await expect(view.queryByRole('button', { name: 'stock DELETE' })).toBeNull();
  },
};

export const SwitchWorkflow: Story = {
  render: WarehouseWorkflow.render,
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const press = async (name: string) =>
      userEvent.click(await view.findByRole('button', { name }));
    const root = view.queryByRole('button', { name: 'Inspect reconcile' });
    // The stacked layout shows the selected workflow in the heading.
    if (canvasElement.clientWidth >= 720) {
      await expect(root).toBeVisible();
      await press('Inspect reconcile');
      await expect(root).toHaveAttribute('aria-pressed', 'true');
      await view.findByText('Verified excerpt');
      await expect(await view.findByRole('button', { name: 'stock SELECT' })).toBeVisible();
      await expect(await view.findByRole('button', { name: 'stock UPDATE' })).toBeVisible();
      await press('Close inspector');
    }
    await press('Inspect UPDATE at stock.ts:12');
    await view.findByText('Line 12');
    await expect(await view.findByText('!dryRun')).toBeVisible();
    await press('reconcile reconcile.ts:5');
    await view.findByText('Line 5');
    const picker = await view.findByLabelText('Workflow');
    picker.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole('option', { name: 'retire' }),
    );
    await view.findByRole('heading', { name: 'Data access · retire' });
    await expect(view.queryByText('Line 5')).toBeNull();
    await expect(await view.findByText('No known reads in this selection.')).toBeVisible();
    await press('stock DELETE');
    await view.findByText('Line 16');
    await userEvent.click(picker);
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole('option', { name: 'report' }),
    );
    await expect(await view.findByText(/Partial coverage/)).toBeVisible();
    await expect(view.queryByRole('region', { name: 'Inspector' })).toBeNull();
    await expect(view.queryByRole('button', { name: 'stock SELECT' })).toBeNull();
  },
};

export const Warehouse: Story = {
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByRole('toolbar', { name: 'Canvas viewport' });
    await expect(await view.findByRole('heading', { name: 'stock' })).toBeVisible();
    await expect(await view.findByText(/Partial SQL coverage/)).toBeVisible();
  },
};

export const SwitchTable: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const button = (name: string) => view.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    for (const [action, line] of [
      ['SELECT', 4],
      ['INSERT', 8],
      ['UPDATE', 12],
      ['DELETE', 16],
    ] as const) {
      const name = action + ' at stock.ts:' + line;
      await press(name);
      await view.findByText('Line ' + line);
      await expect(view.getByRole('region', { name: 'Inspector' })).toHaveTextContent(action);
      await expect(await button('Inspect ' + name)).toHaveAttribute('aria-pressed', 'true');
    }
    await press('Open stock.ts');
    await expect(
      (await view.findByLabelText('Warehouse stock.ts')).querySelector('[aria-current=true]'),
    ).toHaveTextContent('DELETE FROM stock');
    const zones = await button('Inspect zones table');
    zones.focus();
    await userEvent.keyboard('{Enter}');
    await view.findByRole('heading', { name: 'zones' });
    await expect(view.queryByText('Line 16')).toBeNull();
    await expect(view.queryByText('Open stock.ts')).toBeNull();
    await expect(await view.findByText('No known writes in this snapshot.')).toBeVisible();
    await press('Inspect SELECT at zones.ts:4');
    await view.findByText('Line 4');
    const inspector = view.getByRole('region', { name: 'Inspector' });
    await expect(inspector).toHaveTextContent('SELECT name FROM zones');
    await expect(inspector).not.toHaveTextContent('JOIN');
    await press('Inspect DELETE at stock.ts:16');
    await view.findByText('Line 16');
    await expect(await button('DELETE at stock.ts:16')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard('{Escape}');
    await expect(await button('Inspect DELETE at stock.ts:16')).toHaveFocus();
  },
};
