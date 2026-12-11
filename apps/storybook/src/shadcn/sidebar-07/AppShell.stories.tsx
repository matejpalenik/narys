import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { AppShell } from '@narys/ui/components/app-shell';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@narys/ui/components/breadcrumb';
import { ExampleAppSidebar, showMoreProjects } from './fixture';

const meta = {
  title: 'Narys/Primitives/Application Shell',
  component: AppShell,
  tags: ['narys-catalog'],
  args: {
    sidebar: <ExampleAppSidebar />,
    breadcrumb: (
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem className="hidden md:block">
            <BreadcrumbLink href="#">Build Your Application</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="hidden md:block" />
          <BreadcrumbItem>
            <BreadcrumbPage>Data Fetching</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    ),
    children: (
      <>
        <div className="grid auto-rows-min gap-4 md:grid-cols-3">
          <div className="aspect-video rounded-xl bg-muted/50" />
          <div className="aspect-video rounded-xl bg-muted/50" />
          <div className="aspect-video rounded-xl bg-muted/50" />
        </div>
        <div className="min-h-[100vh] flex-1 rounded-xl bg-muted/50 md:min-h-min" />
      </>
    ),
  },
} satisfies Meta<typeof AppShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Collapsed: Story = { args: { defaultOpen: false } };

function luminance(pixels: Uint8ClampedArray) {
  const [red, green, blue] = Array.from(pixels.subarray(0, 3), (channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function focusRingContrast(control: HTMLElement, surface: Element) {
  const style = getComputedStyle(control);
  const ring = style.getPropertyValue('--tw-ring-color').trim();
  const context = control.ownerDocument.createElement('canvas').getContext('2d');
  if (!context || !ring || style.boxShadow === 'none' || !control.matches(':focus-visible')) {
    throw new Error('Expected a visible keyboard focus ring.');
  }

  context.fillStyle = getComputedStyle(surface).backgroundColor;
  context.fillRect(0, 0, 1, 1);
  const background = luminance(context.getImageData(0, 0, 1, 1).data);
  context.fillStyle = ring;
  context.fillRect(0, 0, 1, 1);
  const foreground = luminance(context.getImageData(0, 0, 1, 1).data);
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}

export const KeyboardFocusContrast: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const main = canvas.getByRole('main');
    const toggle = within(main).getByRole('button', { name: 'Toggle Sidebar' });
    await userEvent.tab();
    toggle.focus();
    const toggleContrast = focusRingContrast(toggle, main);

    const body = within(canvasElement.ownerDocument.body);
    const mobile = toggle.getAttribute('aria-haspopup') === 'dialog';
    if (mobile) await userEvent.keyboard('{Enter}');
    const navigation = mobile
      ? within(await body.findByRole('dialog', { name: 'Sidebar' }))
      : canvas;
    const models = navigation.getByRole('button', { name: 'Models' });
    const sidebar = models.closest('[data-sidebar="sidebar"]');
    if (!sidebar) throw new Error('Expected the Models button to have a sidebar surface.');
    models.focus();
    const navigationContrast = focusRingContrast(models, sidebar);

    if (mobile) await userEvent.keyboard('{Escape}');
    models.blur();
    toggle.blur();
    await expect(navigationContrast, 'Sidebar focus-ring contrast').toBeGreaterThanOrEqual(3);
    await expect(toggleContrast, 'Header focus-ring contrast').toBeGreaterThanOrEqual(3);
  },
};

export const KeyboardFocusContrastDark: Story = {
  ...KeyboardFocusContrast,
  tags: ['!dev'],
  globals: { theme: 'dark' },
};

export const RightToLeft: Story = {
  tags: ['!dev'],
  parameters: { verifyRtl: true },
  play: async ({ canvasElement }) => {
    const sidebar = canvasElement.querySelector('[data-slot="sidebar-container"]');
    if (sidebar?.checkVisibility()) {
      const main = within(canvasElement).getByRole('main');
      await expect(main.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        sidebar.getBoundingClientRect().right,
      );
    }
  },
};

export const ToggleSidebar: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = within(canvas.getByRole('main')).getByRole('button', { name: 'Toggle Sidebar' });
    const body = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByText('Data Fetching')).toBeVisible();

    const desktop =
      canvasElement.ownerDocument.defaultView?.matchMedia('(min-width: 48rem)').matches;
    if (desktop) {
      await expect(canvas.getByRole('link', { name: 'History' })).toBeVisible();
      await userEvent.click(toggle);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(canvas.getByText('Projects')).not.toBeVisible();
      await userEvent.hover(canvas.getByRole('button', { name: 'Models' }));
      await body.findByRole('tooltip', { name: 'Models' });
      await userEvent.keyboard('{Control>}b{/Control}');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(canvas.getByText('Projects')).toBeVisible();
      await waitFor(() => expect(body.queryByRole('tooltip', { name: 'Models' })).toBeNull());
    } else {
      await userEvent.click(toggle);
      const drawer = await body.findByRole('dialog', { name: 'Sidebar' });
      await waitFor(() =>
        expect(within(drawer).getByRole('link', { name: 'History' })).toBeVisible(),
      );
      await expect(drawer).toHaveStyle({ width: '288px' });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(body.queryByRole('dialog', { name: 'Sidebar' })).toBeNull());
      await expect(toggle).toHaveFocus();
      await userEvent.keyboard('{Control>}b{/Control}');
      await body.findByRole('dialog', { name: 'Sidebar' });
      await userEvent.keyboard('{Control>}b{/Control}');
      await waitFor(() => expect(body.queryByRole('dialog', { name: 'Sidebar' })).toBeNull());
    }
    toggle.blur();
  },
};

export const UseSdkActions: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const agent = createAgent();
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: /^Toggle Sidebar$/ });
    const body = within(canvasElement.ownerDocument.body);
    const mobile =
      canvasElement.ownerDocument.defaultView?.matchMedia('(width < 48rem)').matches === true;

    if (mobile) {
      const drawerTrigger = agent.snapshot().find((entry) => entry.label === 'Toggle Sidebar');
      await expect(drawerTrigger?.component).toBe('dialog');
      const result = await agent.act({ steps: [{ ref: 'Toggle Sidebar', action: 'press' }] });
      await expect(result.ok, result.error?.message).toBe(true);
      const drawer = await body.findByRole('dialog', { name: 'Sidebar' });
      await expect(toggle).toHaveAttribute('aria-controls', drawer.id);
    }

    const entries = agent
      .snapshot()
      .filter(
        (entry) => !entry.offPage && entry.component !== 'more' && entry.component !== 'closed',
      );
    for (const entry of entries) {
      await expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    const labels = entries.map((entry) => entry.label);
    await expect(labels).toEqual(
      expect.arrayContaining([
        'Playground',
        'History',
        'Design Engineering',
        'More Design Engineering actions',
        'Show more projects',
      ]),
    );

    const teamMenus = entries.filter((entry) => entry.label?.startsWith('Switch team'));
    await expect(teamMenus.map(({ component }) => component)).toEqual(['menu']);
    const opened = await agent.act({ steps: [{ ref: 'Switch team', action: 'press' }] });
    await expect(opened.ok, opened.error?.message).toBe(true);
    const teamChoices = await agent.query({ within: 'Switch team', text: 'Acme Corp.' });
    const teamChoice = Array.isArray(teamChoices) ? teamChoices[0]?.items?.[0] : undefined;
    if (!teamChoice) throw new Error('The team menu did not expose the Acme Corp. choice.');
    const team = await agent.act({
      steps: [{ ref: 'Switch team', action: 'press', args: [teamChoice.label] }],
    });
    await expect(team.ok, team.error?.message).toBe(true);
    await expect(body.getByRole('button', { name: /Switch team.*Acme Corp/ })).toBeVisible();

    showMoreProjects.mockClear();
    const more = await agent.act({ steps: [{ ref: 'Show more projects', action: 'press' }] });
    await expect(more.ok, more.error?.message).toBe(true);
    await expect(showMoreProjects).toHaveBeenCalledOnce();

    if (mobile) {
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(body.queryByRole('dialog', { name: 'Sidebar' })).toBeNull());
      await expect(toggle).toHaveFocus();
    }
  },
};
