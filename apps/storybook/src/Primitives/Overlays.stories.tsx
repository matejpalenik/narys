import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '@narys/ui/components/button';
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@narys/ui/components/alert-dialog';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@narys/ui/components/dialog';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
  PopoverDescription,
} from '@narys/ui/components/popover';
import { Toaster, toast } from '@narys/ui/components/toast';
import { createAgent } from '@ui-sdk/react/agent';
import { expect, screen, waitFor } from 'storybook/test';
const meta = {
  title: 'Narys/Primitives/Overlays',
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Confirm: Story = {
  name: 'Alert Dialog',
  render: () => (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline" />}>Leave team</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>Leave team?</AlertDialogTitle>
        <AlertDialogDescription>You will lose access to team projects.</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Leave</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ),
  play: async ({ canvas, userEvent }) => {
    const open = canvas.getByRole('button', { name: 'Leave team' });
    await userEvent.tab();
    await expect(open).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('alertdialog', { name: 'Leave team?' })).toBeVisible(),
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(open).toHaveFocus());
  },
};
export const Details: Story = {
  name: 'Dialog',
  render: () => (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>View details</DialogTrigger>
      <DialogContent>
        <DialogTitle>Session details</DialogTitle>
        <DialogDescription>Chrome on macOS</DialogDescription>
      </DialogContent>
    </Dialog>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'View details' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Session details' })).toBeVisible(),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.getByRole('button', { name: 'View details' })).toHaveFocus());
  },
};
export const Help: Story = {
  name: 'Popover',
  render: () => (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>View access</PopoverTrigger>
      <PopoverContent>
        <PopoverTitle>Viewer</PopoverTitle>
        <PopoverDescription>Can view team projects.</PopoverDescription>
      </PopoverContent>
    </Popover>
  ),
  play: async ({ canvas, userEvent }) => {
    const open = canvas.getByRole('button', { name: 'View access' });
    await userEvent.click(open);
    await waitFor(() => expect(screen.getByText('Can view team projects.')).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(open).toHaveFocus());
  },
};
export const Saved: Story = {
  name: 'Toast',
  render: () => (
    <>
      <Button onClick={() => toast.success('Changes saved')}>Save changes</Button>
      <Toaster />
    </>
  ),
  play: async ({ userEvent }) => {
    const agent = createAgent();
    const result = await agent.act({ steps: [{ ref: 'Save changes', action: 'press' }] });
    await expect(result.ok).toBe(true);
    await waitFor(() => expect(screen.getByText('Changes saved')).toBeVisible());
    await userEvent.click(screen.getByRole('button', { name: 'Close toast' }));
    await waitFor(() => expect(screen.queryByText('Changes saved')).toBeNull());
  },
};
