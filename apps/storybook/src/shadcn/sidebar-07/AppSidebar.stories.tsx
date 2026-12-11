import type { Meta, StoryObj } from '@storybook/react-vite';
import { AppSidebar } from '@narys/ui/components/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@narys/ui/components/sidebar';
import { ExampleAppSidebar } from './fixture';

const meta = {
  title: 'Narys/Primitives/App Sidebar',
  component: AppSidebar,
  tags: ['narys-catalog'],
  render: () => (
    <SidebarProvider>
      <ExampleAppSidebar />
      <SidebarInset className="items-start p-3">
        <SidebarTrigger />
      </SidebarInset>
    </SidebarProvider>
  ),
} satisfies Meta<typeof AppSidebar>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
