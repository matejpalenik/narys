import { ArchitectureMap } from '@narys/ui/components/architecture-map';
import { Button } from '@narys/ui/components/button';
import { Separator } from '@narys/ui/components/separator';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { ArrowRight, GitFork, Layers, ListOrdered, SquareTerminal } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { useCatalogColorScheme } from '../../.storybook/preview-theme';
import { inspectionFor, replay } from '../../fixtures/taskboard/map-replay';
import {
  questions,
  historicalValidation,
  illustratedValidation,
  type Question,
} from '../../fixtures/taskboard/questions';
import { fixtureLink } from '../../fixtures/taskboard/source-link';

const sections = ['system', 'requests', 'save', 'validation'] as const;
const icons = { system: Layers, requests: ListOrdered, save: GitFork, validation: SquareTerminal };

function Study({ start, includeInferred = false }: { start: Question; includeInferred?: boolean }) {
  const [current, setCurrent] = useState(start);
  const [inferred, setInferred] = useState(includeInferred);
  const [earlier, setEarlier] = useState(includeInferred);
  const historical = current === 'validation' && earlier;
  const item = historical ? historicalValidation : questions[current];
  const data = historical && inferred ? illustratedValidation : item.data;
  function navigate(next: Question) {
    setEarlier(false);
    setInferred(false);
    setCurrent(next);
  }
  const Icon = icons[current];

  return (
    <main className="grid min-h-dvh min-w-0 grid-cols-1 grid-rows-[max(24rem,58dvh)_auto] bg-background text-foreground md:grid-rows-[max(33rem,100dvh_-_16rem)_auto] min-[90rem]:h-dvh min-[90rem]:grid-cols-[minmax(0,1fr)_20rem] min-[90rem]:grid-rows-1">
      <div className="min-h-0 min-w-0">
        <ArchitectureMap
          key={current + String(historical)}
          initialOpen={item.open}
          data={data}
          title="TaskBoard"
          colorScheme={useCatalogColorScheme()}
          inspectionFor={inspectionFor}
          readSource={replay}
          resolveGitHubLink={fixtureLink}
        />
      </div>
      <aside
        aria-label="Engineering questions"
        className="relative min-w-0 border-t bg-card min-[90rem]:overflow-y-auto min-[90rem]:border-s min-[90rem]:border-t-0"
      >
        <nav
          aria-label="Question"
          className="flex h-16 items-center justify-between gap-1 border-b px-3 md:max-[90rem]:h-12 md:max-[90rem]:justify-start"
        >
          {sections.map((key) => (
            <Button
              key={key}
              size="sm"
              className="px-2"
              aria-current={key === current ? 'page' : undefined}
              variant={key === current ? 'default' : 'ghost'}
              onClick={() => navigate(key)}
            >
              {questions[key].title}
            </Button>
          ))}
        </nav>
        <div className="flex flex-col gap-6 p-5 sm:p-6 md:max-[90rem]:grid md:max-[90rem]:grid-cols-3 md:max-[90rem]:gap-4 md:max-[90rem]:p-4">
          <div className="flex flex-col gap-3 md:max-[90rem]:gap-2" aria-live="polite">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Icon className="size-4" aria-hidden="true" />
              {
                {
                  system: 'Application overview',
                  requests: 'Backend operations',
                  save: 'PATCH · After the loop',
                  validation: 'POST · Title check',
                }[current]
              }
            </div>
            <h2 className="text-2xl font-semibold leading-8 text-balance md:max-[90rem]:text-lg">
              {item.question}
            </h2>
            <p className="text-sm leading-5">{item.answer}</p>
          </div>
          <Separator decorative className="md:max-[90rem]:hidden" />
          <dl className="flex flex-col gap-5 md:max-[90rem]:gap-3">
            {item.facts.map(([name, description]) => (
              <div key={name}>
                <dt className="text-sm font-semibold">{name}</dt>
                <dd className="mt-1 text-sm leading-5 text-muted-foreground">{description}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col min-w-0 items-start gap-3 bg-muted p-4 md:max-[90rem]:gap-2 md:max-[90rem]:self-start md:max-[90rem]:p-3">
            {current === 'save' ? (
              <>
                <p className="text-sm font-semibold">Static flow · Partial coverage</p>
                <code className="max-w-full text-xs leading-5 break-words">
                  processed &gt; 0 &amp;&amp; !command.dryRun
                </code>
                <p className="text-xs leading-4 text-muted-foreground">
                  Inspect the guard at line 87. This view omits exceptions and implicit iterator
                  cleanup.
                </p>
              </>
            ) : historical ? (
              <>
                <p aria-live="polite" className="text-sm font-semibold">
                  {inferred ? 'Inferred paths included' : 'Inferred paths hidden'}
                </p>
                <p className="text-xs leading-4 text-muted-foreground">
                  {inferred
                    ? 'Dash-dot arrows illustrate a hypothesis. The original graph has no transitions here.'
                    : 'Statements stay visible even when the path between them is unknown.'}
                </p>
                <Button variant="outline" onClick={() => setInferred(!inferred)}>
                  {inferred ? 'Hide inferred paths' : 'Show inferred paths'}
                </Button>
                <Button variant="link" onClick={() => navigate('validation')}>
                  Return to current analysis
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">Static flow</p>
                <p className="text-xs leading-4 text-muted-foreground">
                  Arrows show possible steps on normal completion. This view hides exceptions. A
                  source excerpt cannot confirm a runtime path.
                </p>
                {current === 'validation' && (
                  <Button variant="outline" onClick={() => setEarlier(true)}>
                    Compare earlier analysis
                  </Button>
                )}
              </>
            )}
          </div>
          <Button
            className="self-start md:max-[90rem]:absolute md:max-[90rem]:end-4 md:max-[90rem]:top-2"
            variant="link"
            onClick={() => navigate(item.next)}
          >
            {item.action} <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      </aside>
    </main>
  );
}

const meta = {
  title: 'Narys/Journeys/TaskBoard questions',
  component: Study,
  render: (args) => <Study key={args.start + String(args.includeInferred)} {...args} />,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    start: { control: 'select', options: sections },
    includeInferred: { control: 'boolean' },
  },
} satisfies Meta<typeof Study>;
export default meta;
type Story = StoryObj<typeof meta>;
export const System: Story = { args: { start: 'system' } };
export const Requests: Story = { args: { start: 'requests' } };
export const SaveRule: Story = { args: { start: 'save' } };
export const Validation: Story = { args: { start: 'validation' } };
export const Inferred: Story = { args: { start: 'validation', includeInferred: true } };

export const CheckThePath: Story = {
  tags: ['!dev'],
  args: { start: 'system' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = (name: string) => canvas.findByRole('button', { name });
    const press = async (name: string) => userEvent.click(await button(name));
    await canvas.findByRole('toolbar', { name: 'Canvas viewport' });
    await press('Separate the requests');
    await expect(await button('Expand Apply task operations')).toBeVisible();
    await press('Follow PATCH to the save rule');
    await expect(
      await canvas.findByLabelText('Yes from Anything processed and dry run off? to Call saveAll'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByLabelText(
        'No from Anything processed and dry run off? to Return processed, skipped, dry run',
      ),
    ).toBeInTheDocument();
    await press('Inspect source for Call saveAll');
    await expect(await canvas.findByText('Line 88')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await press('Expand For each operation');
    await press('Expand Task missing or cannot apply?');
    await expect(
      await canvas.findByLabelText(
        'Continue from Continue to next iteration to For each operation',
      ),
    ).toBeInTheDocument();
    await press('Compare with POST validation');
    const flow = 'Inferred flow · Yes from Check condition to Return HTTP 400';
    await expect(canvas.queryByLabelText(flow)).toBeNull();
    const confirmed = 'Yes from Missing or invalid title? to Return HTTP 400';
    await expect(await canvas.findByLabelText(confirmed)).toBeInTheDocument();
    await expect(
      canvas.getByLabelText('No from Missing or invalid title? to Return HTTP 201'),
    ).toBeInTheDocument();
    const inspect = await button('Inspect source for Return HTTP 400');
    inspect.focus();
    await userEvent.keyboard('{Enter}');
    await expect(await canvas.findByText('Line 57')).toBeVisible();
    await expect(canvas.getByText('Verified excerpt')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(inspect).toHaveFocus();
    await press('Compare earlier analysis');
    await expect(await canvas.findByText('Inferred paths hidden')).toBeVisible();
    await expect(canvas.queryByLabelText(confirmed)).toBeNull();
    await expect(canvas.queryByLabelText(flow)).toBeNull();
    await press('Inspect source for Return HTTP 400');
    const inspector = await canvas.findByRole('region', { name: 'Inspector' });
    await expect(inspector.closest('.react-flow, [data-node-id]')).toBeNull();
    await expect(await within(inspector).findByText('Line 57')).toBeVisible();
    const result = await createAgent().act({
      steps: [{ ref: 'Show inferred paths', action: 'press' }],
    });
    await expect(result.ok, result.error?.message).toBe(true);
    await expect(await canvas.findByLabelText(flow)).toBeInTheDocument();
    await expect(
      canvas.getByLabelText('Inferred flow · No from Check condition to Return HTTP 201'),
    ).toBeInTheDocument();
    await expect(within(inspector).getByText('Verified excerpt')).toBeVisible();
    await press('Hide inferred paths');
    await waitFor(() => expect(canvas.queryByLabelText(flow)).toBeNull());
    await expect(canvas.getByText('Line 57')).toBeVisible();
    await press('Return to current analysis');
    await expect(await canvas.findByLabelText(confirmed)).toBeInTheDocument();
    await expect(canvas.queryByText('Line 57')).toBeNull();
    await press('Back to the system');
    await expect(await button('Expand Backend')).toBeVisible();
    await expect(canvas.queryByText('Line 57')).toBeNull();
  },
};
