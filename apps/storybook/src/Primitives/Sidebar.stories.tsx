import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button as ButtonPrimitive } from '@ui-sdk/react/button';
import { Folder, LayoutDashboard } from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@narys/ui/components/sidebar';

const meta = {
  title: 'Narys/Primitives/Sidebar',
  component: Sidebar,
  tags: ['narys-catalog'],
  args: { collapsible: 'icon' },
  render: (args) => (
    <SidebarProvider>
      <Sidebar {...args}>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<ButtonPrimitive render={<a href="#overview" />} />}
                  tooltip="Overview"
                >
                  <LayoutDashboard aria-hidden="true" />
                  <span>Overview</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<ButtonPrimitive render={<a href="#files" />} />}
                  tooltip="Files"
                >
                  <Folder aria-hidden="true" />
                  <span>Files</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="items-start p-3">
        <SidebarTrigger />
      </SidebarInset>
    </SidebarProvider>
  ),
} satisfies Meta<typeof Sidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Floating: Story = { args: { variant: 'floating' } };
