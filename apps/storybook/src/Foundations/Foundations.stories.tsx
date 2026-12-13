import { designUrl, storyDesign } from '../../.storybook/figma';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { Button } from '@narys/ui/components/button';
import { Separator } from '@narys/ui/components/separator';
import { ExternalLink, Plus } from 'lucide-react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ColorRoles } from './ColorRoles';
import { Iconography as LucideInventory } from './Iconography';

const meta = {
  title: 'Narys/Foundations',
  tags: ['narys-catalog'],
  parameters: { controls: { disable: true } },
  decorators: [
    function Foundation(Story, { name, id, parameters }) {
      const { guidance } = parameters;
      return (
        <main className="mx-auto max-w-7xl bg-background px-4 py-6 font-sans text-foreground sm:p-10">
          <header className="mb-6 grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              <span className="flex gap-4">
                01 <span>/</span> FOUNDATIONS
              </span>
              <a
                className="flex items-center gap-1 underline-offset-4 hover:underline"
                href={storyDesign(id)}
                target="_blank"
                rel="noreferrer"
              >
                Figma <ExternalLink aria-hidden="true" className="size-3" />
              </a>
            </div>
            <h1 className="font-heading text-2xl font-semibold">{name}</h1>
            <p className="max-w-3xl text-sm text-muted-foreground">{guidance}</p>
          </header>
          <Separator />
          <div className="mt-6">
            <Story />
          </div>
        </main>
      );
    },
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Colors: Story = {
  parameters: {
    guidance:
      'Switch the Storybook theme to compare the resolved CSS values. The last group uses the application shell scope.',
  },
  render: () => <ColorRoles />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getAllByText(/^oklch\(/)).toHaveLength(40));
    const shell = canvas.getByRole('heading', { name: 'Shell overrides' }).nextElementSibling;
    if (!shell) throw new Error('Missing shell palette.');
    const css = getComputedStyle(shell);
    await expect(css.getPropertyValue('--sidebar-primary')).toBe(
      css.getPropertyValue('--sidebar-accent-foreground'),
    );
    await expect(css.getPropertyValue('--sidebar-primary-foreground')).toBe(
      css.getPropertyValue('--sidebar'),
    );
  },
};

const styles = [
  ['UI/Label', 'font-sans text-xs font-medium', 'Inspect source', 12, 16, 500],
  ['UI/Value', 'font-sans text-xs', 'owner/repository', 12, 16, 400],
  [
    'UI/Relaxed',
    'font-sans text-xs/relaxed',
    'Select a node to inspect its source.',
    12,
    19.5,
    400,
  ],
  ['Body/Small', 'font-sans text-sm', 'Task operations', 14, 20, 400],
  ['Body/Emphasis', 'font-sans text-sm font-medium', 'Task operations', 14, 20, 500],
  ['Body/Default', 'font-sans text-base', 'Task operations', 16, 24, 400],
  ['Heading/Node', 'font-heading text-sm font-semibold', 'Task operations', 14, 20, 600],
  ['Heading/Section', 'font-heading text-base font-semibold', 'Task operations', 16, 24, 600],
  ['Heading/Panel', 'font-heading text-lg font-semibold', 'Task operations', 18, 28, 600],
  ['Heading/Title', 'font-heading text-2xl font-semibold', 'Task operations', 24, 32, 600],
  ['Heading/Cover', 'font-heading text-3xl font-semibold', 'Task operations', 30, 36, 600],
  ['Shell/Label', 'app-shell-theme text-xs font-medium', 'Workspace', 12, 16, 500],
  ['Shell/Body', 'app-shell-theme text-sm', 'Workspace', 14, 20, 400],
  ['Shell/Active', 'app-shell-theme text-sm font-medium', 'Workspace', 14, 20, 500],
  ['Code/Metadata', 'font-mono text-xs', 'src/tasks.ts', 12, 16, 400],
  ['Code/Value', 'font-mono text-xs font-medium', 'src/tasks.ts', 12, 16, 500],
  ['Code/Source', 'font-mono text-sm', 'src/tasks.ts', 14, 20, 400],
] as const;

export const Typography: Story = {
  parameters: {
    guidance:
      'Use IBM Plex Sans for content and headings, Geist for the application shell and Geist Mono for source. Measurements show font size and line height in pixels.',
  },
  render: () => (
    <dl>
      {styles.map(([name, classes, sample, size, line]) => (
        <div key={name} className="grid items-center gap-2 border-b py-2 sm:grid-cols-[10rem_1fr]">
          <dt className="font-mono text-xs text-muted-foreground">{name}</dt>
          <dd className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[1fr_21rem_5rem]">
            <span className={classes}>{sample}</span>
            <code className="col-span-2 row-start-2 text-xs text-muted-foreground lg:col-span-1 lg:row-auto">
              {classes}
            </code>
            <span className="text-right font-mono text-xs">
              {size}/{line}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  ),
  play: async ({ canvasElement }) => {
    const samples = within(canvasElement).getAllByRole('definition');
    await expect(samples).toHaveLength(styles.length);
    for (const [index, [name, , , size, line, weight]] of styles.entries()) {
      const sample = samples[index].firstElementChild;
      if (!sample) throw new Error('Missing specimen for ' + name);
      const css = getComputedStyle(sample);
      const family = name.startsWith('Shell/')
        ? 'Geist Variable'
        : name.startsWith('Code/')
          ? 'Geist Mono Variable'
          : 'IBM Plex Sans';
      await expect(css.fontFamily.split(',')[0].replaceAll('"', '')).toBe(family);
      await expect([css.fontSize, css.lineHeight, css.fontWeight]).toEqual([
        size + 'px',
        line + 'px',
        String(weight),
      ]);
      const faces = await sample.ownerDocument.fonts.load(
        `${weight} ${size}px "${family}"`,
        sample.textContent ?? '',
      );
      await expect(faces.length, name).toBeGreaterThan(0);
    }
  },
};

const steps = [0, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20, 24];

export const Spacing: Story = {
  parameters: {
    guidance:
      'Each step uses the Tailwind spacing unit. One step equals 4 px at a 16 px root size.',
  },
  render: () => (
    <dl className="grid gap-x-12 gap-y-3 font-mono text-xs sm:grid-cols-2 lg:grid-cols-3">
      {steps.map((step) => (
        <div key={step} className="grid grid-cols-[4rem_1fr] gap-3">
          <dt>× {step}</dt>
          <dd className="flex items-center gap-3">
            <span className="w-12">{step * 4} px</span>
            <span className="h-2 bg-primary" style={{ width: `calc(var(--spacing) * ${step})` }} />
          </dd>
        </div>
      ))}
    </dl>
  ),
  play: async ({ canvasElement }) => {
    const bars = within(canvasElement).getAllByRole('definition');
    await expect(bars.map((bar) => bar.lastElementChild?.getBoundingClientRect().width)).toEqual(
      steps.map((step) => step * 4),
    );
  },
};

const sizes = [
  ['xs', 'icon-xs', 24],
  ['sm', 'icon-sm', 28],
  ['default', 'icon', 32],
  ['lg', 'icon-lg', 36],
] as const;

const widths = [
  ['Menu minimum', 'w-32', 128],
  ['Skeleton example', 'w-36', 144],
  ['Desktop sidebar', 'w-64', 256],
  ['Side sheet maximum', 'w-sm', 384],
] as const;

export const Sizing: StoryObj<{ onClick: () => void }> = {
  parameters: {
    guidance:
      'Lyra buttons use the same height for text and icon controls. The width samples shrink to fit the preview.',
  },
  args: { onClick: fn() },
  render: ({ onClick }) => (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <section>
        <h2 className="font-heading font-semibold">Button heights</h2>
        <ul>
          {sizes.map(([size, icon, height]) => (
            <li
              key={size}
              className="grid grid-cols-[1fr_1fr_3rem] items-center gap-2 border-b py-4"
            >
              <Button className="justify-self-start" size={size} onClick={onClick}>
                {size}
              </Button>
              <div className="flex flex-wrap items-center gap-3">
                <Button size={icon} aria-label={'Add · ' + icon} onClick={onClick}>
                  <Plus aria-hidden="true" />
                </Button>
                <code className="text-xs">{icon}</code>
              </div>
              <span className="text-right font-mono text-xs">{height} px</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-heading font-semibold">Surface widths</h2>
        <ul aria-label="Surface widths">
          {widths.map(([name, width, px]) => (
            <li key={width} className="flex flex-col gap-2 border-b py-4">
              <span className="flex items-center justify-between gap-2 text-sm">
                {name}
                <span className="font-mono text-xs">{px} px</span>
              </span>
              <span aria-hidden="true" className={`h-2 max-w-full bg-primary ${width}`} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const agent = createAgent();
    const names = agent
      .snapshot()
      .filter((entry) => !entry.offPage)
      .map((entry) => entry.label);
    for (const [size, icon, height] of sizes) {
      const button = canvas.getByRole('button', { name: size });
      const label = 'Add · ' + icon;
      const add = canvas.getByRole('button', { name: label });
      await expect(names).toEqual(expect.arrayContaining([size, label]));
      await expect([button.offsetHeight, add.offsetWidth, add.offsetHeight]).toEqual([
        height,
        height,
        height,
      ]);
      await userEvent.click(button);
      await userEvent.tab();
      await expect(add).toHaveFocus();
      await userEvent.keyboard('{Enter}');
    }
    const result = await agent.act({ steps: [{ ref: 'Add · icon-lg', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(args.onClick).toHaveBeenCalledTimes(sizes.length * 2 + 1);
    const list = canvas.getByRole('list', { name: 'Surface widths' });
    await expect(canvas.getByRole('main').scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth,
    );
    await expect(
      within(list)
        .getAllByRole('listitem')
        .map((row) => row.lastElementChild?.clientWidth),
    ).toEqual(widths.map(([, , px]) => Math.min(px, list.clientWidth)));
  },
};

const corners = [
  ['rounded-none', 0],
  ['rounded-xs', 2],
  ['rounded-sm', 6],
  ['rounded-md', 8],
  ['rounded-(--radius)', 10],
  ['rounded-lg', 10],
  ['rounded-xl', 14],
  ['rounded-2xl', 18],
  ['rounded-3xl', 22],
  ['rounded-4xl', 26],
  ['rounded-full', 'full'],
] as const;

export const Radius: Story = {
  name: 'Radius and elevation',
  parameters: {
    guidance:
      'The base radius is 0.625rem. Lyra buttons and inputs have square corners. Reserve shadows for floating surfaces.',
  },
  render: () => (
    <div className="grid gap-8">
      <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-6">
        {corners.map(([radius, value]) => (
          <div key={radius} className="flex flex-col gap-2 font-mono text-xs">
            <dt>{radius === 'rounded-(--radius)' ? '--radius' : radius}</dt>
            <dd className="flex flex-col gap-2">
              <span className={`size-16 border bg-muted ${radius}`} />
              {value === 'full' ? 'Full' : value + ' px'}
            </dd>
          </div>
        ))}
      </dl>
      <section>
        <h2 className="mb-3 font-heading font-semibold">Elevation</h2>
        <ul className="grid grid-cols-2 gap-5 bg-muted p-5 md:grid-cols-4">
          {['shadow-xs', 'shadow-sm', 'shadow-md', 'shadow-lg'].map((shadow) => (
            <li
              key={shadow}
              className={`bg-card py-6 text-center font-mono text-xs text-card-foreground ${shadow}`}
            >
              {shadow}
            </li>
          ))}
        </ul>
      </section>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const samples = within(canvasElement).getAllByRole('definition');
    for (const [index, [name, value]] of corners.entries()) {
      const sample = samples[index].firstElementChild;
      if (!sample) throw new Error('Missing specimen for ' + name);
      const radius = parseFloat(getComputedStyle(sample).borderTopLeftRadius);
      if (value === 'full') await expect(radius).toBeGreaterThanOrEqual(sample.clientHeight / 2);
      else await expect(radius, name).toBe(value);
    }
  },
};

export const Iconography: Story = {
  parameters: {
    guidance:
      'Use these named lucide-react exports. Keep decorative icons hidden from assistive technology and give each icon button an accessible name.',
  },
  render: () => <LucideInventory />,
  play: async ({ canvasElement }) => {
    const icons = canvasElement.querySelectorAll('li svg[aria-hidden="true"]');
    await expect(icons).toHaveLength(38 + 5);
    await expect(
      Array.from(icons)
        .slice(0, 5)
        .map((icon) => icon.getBoundingClientRect().width),
    ).toEqual([12, 14, 16, 20, 24]);
  },
};

const designs = [
  ['Foundations', '2:2'],
  ['Primitives', '2:3'],
  ['Sidebars', '75:681'],
  ['Better Auth UI', '75:682'],
  ['Better Auth screens', '75:683'],
  ['Workspace shell', '104:1912'],
] as const;
const planned = [
  ['Node kind', '10:47'],
  ['Revision marker', '10:48'],
  ['Architecture node', '10:111'],
  ['Connection handle', '29:148'],
  ['Edge label', '29:151'],
  ['Architecture group', '29:155'],
  ['Architecture edge', '29:273'],
  ['Viewport controls', '10:141'],
  ['Source evidence', '10:223'],
  ['Contextual inspection', '11:91'],
  ['Revision comparison', '11:250'],
] as const;

export const DesignIndex: Story = {
  parameters: {
    guidance:
      'Open a section in Figma, or use the Figma link in the toolbar to see the design for the current story.',
  },
  render: () => (
    <div className="grid gap-8 md:grid-cols-2">
      {(
        [
          ['In Storybook', designs],
          ['Designs awaiting implementation', planned],
        ] as const
      ).map(([title, items]) => (
        <section key={title}>
          <h2 className="mb-3 text-base font-semibold">{title}</h2>
          <ul>
            {items.map(([name, nodeId]) => (
              <li key={nodeId} className="border-t">
                <a
                  className="flex items-center justify-between gap-2 py-3 text-sm underline-offset-4 hover:underline"
                  href={designUrl(nodeId)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {name}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  ),
};
