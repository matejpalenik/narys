import type { Meta, StoryObj } from '@storybook/react-vite';
import { Separator } from '@narys/ui/components/separator';

const meta = {
  title: 'Narys/Primitives/Separator',
  component: Separator,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  render: (args) => (
    <div className="grid w-64 max-w-full gap-3 text-sm">
      <span>Workspace details</span>
      <Separator {...args} />
      <span>Repository settings</span>
    </div>
  ),
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Vertical: Story = {
  args: { orientation: 'vertical' },
  render: (args) => (
    <div className="flex h-8 items-center gap-3 text-sm">
      <span>Overview</span>
      <Separator {...args} />
      <span>Files</span>
    </div>
  ),
};
