import { Button } from '@narys/ui/components/button';
import { SourceEvidence, type SourceHighlight } from '@narys/ui/components/source-evidence';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createAgent } from '@ui-sdk/react/agent';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  highlights,
  invocationResolution,
  sources,
} from '../../fixtures/taskboard/source.generated';
import { fixtureLink, reference } from '../../fixtures/taskboard/source-link';

type Example = keyof typeof sources;
const ranges: Partial<Record<Example, readonly SourceHighlight[]>> = highlights;
type Props = { example: Example; details: boolean };
function Preview({ example, details }: Props) {
  const source = sources[example];
  return (
    <div className="grid min-h-screen grid-cols-1 place-items-center py-4 sm:px-4">
      <SourceEvidence
        source={source}
        highlights={ranges[example]}
        invocationResolution={example === 'invocation' ? invocationResolution : undefined}
        resolveGitHubLink={fixtureLink}
        defaultDetailsOpen={details}
      />
    </div>
  );
}

const meta = {
  title: 'Narys/Components/Source Evidence',
  component: Preview,
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    example: { control: 'select', options: Object.keys(sources) },
    details: { control: false },
  },
  args: { example: 'invocation', details: false },
} satisfies Meta<typeof Preview>;

export default meta;
type Story = StoryObj<typeof meta>;

const checkSource: Story['play'] = async ({ args, canvasElement }) => {
  const source = sources[args.example];
  const { location } = source;
  const canvas = within(canvasElement);
  const card = canvas.getByRole('region', { name: 'Source evidence' });
  const lines =
    location.startLine === location.endLine
      ? `Line ${location.startLine}`
      : `Lines ${location.startLine}–${location.endLine}`;
  await expect(canvas.getByText(location.path)).toBeVisible();
  await expect(canvas.getByText(lines)).toBeVisible();
  await expect(canvas.getByText(location.repositoryIdentifier)).toBeVisible();
  const code = card.querySelector('code');
  if (source.status === 'verified') {
    await expect(canvas.getByText('Verified excerpt')).toBeVisible();
    await expect(code?.textContent).toBe(source.excerpt);
    await expect(code?.innerText).toBe(source.excerpt);
    await expect(code?.querySelectorAll('span').length).toBeGreaterThan(0);
  } else {
    const labels = {
      unavailable: 'Unavailable',
      'integrity-failure': 'Unverified',
      'too-large': 'Too large',
    };
    await expect(canvas.getByText(labels[source.status])).toBeVisible();
    await expect(canvas.queryByText('Verified excerpt')).toBeNull();
    await expect(code).toBeNull();
    await expect(card).not.toHaveTextContent(sources.invocation.excerpt);
  }
  if (args.example === 'invocation') {
    const link = canvas.getByRole('link', {
      name: 'Open src/tasks.ts at line 88 on GitHub (new tab)',
    });
    await expect(link).toHaveAttribute('href', reference);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('data-variant', 'ghost');
    await expect(card).toHaveTextContent('which implementation is used or whether the call ran');
    await expect(
      Array.from(card.querySelectorAll('code span'), (span) => span.textContent),
    ).toEqual(['this', 'saveAll', 'values']);
  } else {
    await expect(canvas.queryByRole('link')).toBeNull();
  }
  const button = canvas.getByRole('button', { name: 'Source details' });
  await expect(button).toHaveAttribute('aria-expanded', String(args.details));
  if (args.details) {
    await expect(canvas.getByText(location.revisionIdentifier)).toBeVisible();
    await expect(canvas.getByText(location.fileSha256)).toBeVisible();
  } else {
    await expect(canvas.queryByText(location.revisionIdentifier)).toBeNull();
  }
  for (const element of [card, ...card.querySelectorAll('pre, bdi, dd')]) {
    await expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  }
};

export const Invocation: Story = { play: checkSource };
export const Request: Story = { args: { example: 'request' }, play: checkSource };
export const Handler: Story = { args: { example: 'handler' }, play: checkSource };
export const Details: Story = { args: { details: true }, play: checkSource };
export const Unavailable: Story = { args: { example: 'unavailable' }, play: checkSource };
export const IntegrityFailure: Story = { args: { example: 'integrity' }, play: checkSource };
export const TooLarge: Story = { args: { example: 'oversized' }, play: checkSource };

export const Keyboard: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Source details' });
    canvas.getByRole('link').focus();
    await userEvent.tab();
    await expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(
      await canvas.findByText(sources.invocation.location.revisionIdentifier),
    ).toBeVisible();
    await userEvent.keyboard(' ');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toHaveFocus();
    const agent = createAgent();
    await expect(agent.snapshot().map(({ label }) => label)).toEqual(
      expect.arrayContaining([
        'Source details',
        'Open src/tasks.ts at line 88 on GitHub (new tab)',
      ]),
    );
    const result = await agent.act({ steps: [{ ref: 'Source details', action: 'press' }] });
    await expect(result.ok, result.error?.message).toBe(true);
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
  },
};

function ChangingSelection() {
  const [step, setStep] = useState(0);
  const states = [sources.invocation, sources.integrity, sources.request, sources.handler, null];
  return (
    <>
      <Button onClick={() => setStep(step + 1)}>Next result</Button>
      <SourceEvidence source={states[step] ?? null} resolveGitHubLink={fixtureLink} />
    </>
  );
}

export const SelectionChanges: Story = {
  tags: ['!dev'],
  render: () => <ChangingSelection />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const next = canvas.getByRole('button', { name: 'Next result' });
    await userEvent.click(canvas.getByRole('button', { name: 'Source details' }));
    await expect(canvas.getByText(sources.invocation.location.fileSha256)).toBeVisible();
    await userEvent.click(next);
    await expect(canvas.getByText('Unverified')).toBeVisible();
    await expect(canvasElement.querySelector('code, a, dd')).toBeNull();
    for (const source of [sources.request, sources.handler]) {
      await userEvent.click(next);
      await expect(canvasElement.querySelector('code')?.textContent).toBe(source.excerpt);
      await expect(canvasElement.querySelector('code span, a')).toBeNull();
      await expect(canvas.getByRole('button', { name: 'Source details' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await userEvent.click(canvas.getByRole('button', { name: 'Source details' }));
    }
    await userEvent.click(next);
    await expect(canvas.queryByRole('region')).toBeNull();
    await expect(canvasElement).not.toHaveTextContent('fixture/taskboard');
  },
};

export const PlainFallback: Story = {
  tags: ['!dev'],
  parameters: { verifyRtl: true },
  render: () => (
    <SourceEvidence
      source={sources.request}
      highlights={[
        { start: 5, end: 9, kind: 'function' },
        { start: 7, end: 11, kind: 'keyword' },
      ]}
      resolveGitHubLink={() => reference}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('code')?.textContent).toBe(sources.request.excerpt);
    await expect(canvasElement.querySelector('pre')).toHaveAttribute('dir', 'ltr');
    await expect(canvasElement.querySelector('code span, a')).toBeNull();
  },
};
