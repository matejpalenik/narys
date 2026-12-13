import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { buttonVariants } from '@narys/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@narys/ui/components/dropdown-menu';

const meta = {
  title: 'Narys/Primitives/Dropdown Menu',
  component: DropdownMenu,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: {
    onAction: fn(),
    children: (
      <>
        <DropdownMenuTrigger className={buttonVariants({ variant: 'outline' })}>
          Workspace actions
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspace</DropdownMenuLabel>
            <DropdownMenuItem value="rename">Rename</DropdownMenuItem>
            <DropdownMenuItem value="duplicate">Duplicate</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </>
    ),
  },
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SelectAction: Story = {
  tags: ['!dev'],
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Workspace actions' });
    const document = within(canvasElement.ownerDocument.body);
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(await document.findByRole('menuitem', { name: 'Rename' }));
    await expect(args.onAction).toHaveBeenCalledWith('rename', expect.anything());
    await expect(trigger).toHaveFocus();
  },
};

export const Items: Story = {
  args: {
    defaultOpen: true,
    children: (
      <>
        <DropdownMenuTrigger className={buttonVariants({ variant: 'outline' })}>
          Actions
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspace</DropdownMenuLabel>
            <DropdownMenuItem value="rename">Rename</DropdownMenuItem>
            <DropdownMenuItem value="archive" disabled>
              Archive
            </DropdownMenuItem>
            <DropdownMenuItem value="delete" variant="destructive">
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </>
    ),
  },
};
