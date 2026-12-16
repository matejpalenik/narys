import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar } from '@narys/ui/components/calendar';
import { Checkbox } from '@narys/ui/components/checkbox';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@narys/ui/components/combobox';
import { Field, FieldDescription, FieldLabel } from '@narys/ui/components/field';
import { Input } from '@narys/ui/components/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@narys/ui/components/input-group';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@narys/ui/components/input-otp';
import { Label } from '@narys/ui/components/label';
import { RadioGroup, RadioGroupItem } from '@narys/ui/components/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@narys/ui/components/select';
import { Slider } from '@narys/ui/components/slider';
import { Switch } from '@narys/ui/components/switch';
import { Textarea } from '@narys/ui/components/textarea';
import { createAgent } from '@ui-sdk/react/agent';
import { Search } from 'lucide-react';
import { expect, within, userEvent, screen, waitFor } from 'storybook/test';

const meta = {
  title: 'Narys/Primitives/Forms',
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-64 max-w-[calc(100vw-2rem)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
const teams = ['Design', 'Engineering', 'Product'];
export const Date: Story = {
  name: 'Calendar',
  render: () => <Calendar mode="single" defaultMonth="2026-12" defaultValue="2026-12-10" />,
};
export const Updates: Story = {
  name: 'Checkbox',
  render: () => (
    <Label>
      <Checkbox defaultChecked />
      Product updates
    </Label>
  ),
  play: async ({ canvasElement }) => {
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: 'Product updates', action: 'toggle' }] });
    await expect(result.ok).toBe(true);
    const checkbox = within(canvasElement).getByRole('checkbox');
    await expect(checkbox).not.toBeChecked();
    checkbox.focus();
    await userEvent.keyboard(' ');
    await expect(checkbox).toBeChecked();
  },
};
export const Team: Story = {
  name: 'Combobox',
  render: () => (
    <Combobox>
      <ComboboxInput aria-label="Team" placeholder="Find a team" />
      <ComboboxContent>
        <ComboboxList>
          {teams.map((team) => (
            <ComboboxItem key={team} value={team} label={team}>
              {team}
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('combobox', { name: 'Team' });
    await userEvent.type(field, 'Eng');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Engineering' })).toBeVisible());
    await expect(screen.queryByRole('option', { name: 'Product' })).toBeNull();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(field).toHaveValue('Engineering'));
    await expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.keyboard('{Escape}');
  },
};
export const Email: Story = {
  name: 'Field',
  render: () => (
    <Field>
      <FieldLabel htmlFor="address">Email</FieldLabel>
      <Input type="email" autoComplete="email" id="address" placeholder="name@example.com" />
      <FieldDescription>Use your work email.</FieldDescription>
    </Field>
  ),
};
export const SearchField: Story = {
  name: 'Input Group',
  render: () => (
    <InputGroup>
      <InputGroupInput aria-label="Search projects" placeholder="Search projects" />
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
    </InputGroup>
  ),
};
export const Code: Story = {
  name: 'Input OTP',
  render: () => (
    <InputOTP aria-label="Verification code" maxLength={6} pattern="digits" defaultValue="123">
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((position) => (
          <InputOTPSlot key={position} index={position} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  ),
};
export const Name: Story = {
  name: 'Label',
  render: () => (
    <div className="grid gap-2">
      <Label htmlFor="name">Name</Label>
      <Input autoComplete="name" id="name" placeholder="Full name" />
    </div>
  ),
};
export const Access: Story = {
  name: 'Radio Group',
  render: () => (
    <RadioGroup aria-label="Access" defaultValue="viewer">
      <Label>
        <RadioGroupItem value="viewer" />
        Viewer
      </Label>
      <Label>
        <RadioGroupItem value="editor" />
        Editor
      </Label>
    </RadioGroup>
  ),
};
export const Role: Story = {
  name: 'Select',
  render: () => (
    <Select defaultValue="Viewer">
      <SelectTrigger className="w-full" aria-label="Role">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="Viewer">Viewer</SelectItem>
        <SelectItem value="Editor">Editor</SelectItem>
      </SelectContent>
    </Select>
  ),
};
export const Interval: Story = {
  name: 'Slider',
  render: () => <Slider aria-label="Reminder interval" defaultValue={40} />,
};
export const Notifications: Story = {
  name: 'Switch',
  render: () => (
    <Label>
      <Switch defaultChecked />
      Email notifications
    </Label>
  ),
  play: async ({ canvas, userEvent }) => {
    const control = canvas.getByRole('switch', { name: 'Email notifications' });
    await userEvent.tab();
    await expect(control).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(control).not.toBeChecked();
    await userEvent.keyboard(' ');
    await expect(control).toBeChecked();
  },
};
export const Description: Story = {
  name: 'Textarea',
  render: () => <Textarea aria-label="Description" placeholder="Add a description" />,
};
