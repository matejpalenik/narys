import type { Meta, StoryObj } from '@storybook/react-vite';
import { Skeleton } from '@narys/ui/components/skeleton';

const meta = {
  title: 'Narys/Primitives/Skeleton',
  component: Skeleton,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: { className: 'h-4 w-36' },
  render: (args) => (
    <div role="status" aria-label="Loading profile" className="flex items-center gap-3">
      <Skeleton className="size-10" />
      <div className="grid gap-2">
        <Skeleton {...args} />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  ),
} satisfies Meta<typeof Skeleton>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
