import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { buttonVariants } from '@narys/ui/components/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@narys/ui/components/sheet';

const meta = {
  title: 'Narys/Primitives/Sheet',
  component: Sheet,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: {
    children: (
      <>
        <SheetTrigger className={buttonVariants({ variant: 'outline' })}>Open details</SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Workspace details</SheetTitle>
            <SheetDescription>The workspace is connected to the main branch.</SheetDescription>
          </SheetHeader>
          <SheetFooter>
            <SheetClose className={buttonVariants({ variant: 'outline' })}>Done</SheetClose>
          </SheetFooter>
        </SheetContent>
      </>
    ),
  },
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const KeyboardDismissal: Story = {
  tags: ['!dev'],
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Open details' });
    const document = within(canvasElement.ownerDocument.body);
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await document.findByRole('dialog', { name: 'Workspace details' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.queryByRole('dialog')).toBeNull());
    await expect(trigger).toHaveFocus();
  },
};
