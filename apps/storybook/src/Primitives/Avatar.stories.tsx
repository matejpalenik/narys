import type { Meta, StoryObj } from '@storybook/react-vite';
import { Avatar, AvatarFallback, AvatarImage } from '@narys/ui/components/avatar';
import avatarImage from '../shadcn/sidebar-07/shadcn.jpg';

const meta = {
  title: 'Narys/Primitives/Avatar',
  component: Avatar,
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  args: {
    children: (
      <>
        <AvatarImage src={avatarImage} alt="Shadcn" />
        <AvatarFallback className="text-foreground">CN</AvatarFallback>
      </>
    ),
  },
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Fallback: Story = {
  args: { children: <AvatarFallback className="text-foreground">CN</AvatarFallback> },
};
