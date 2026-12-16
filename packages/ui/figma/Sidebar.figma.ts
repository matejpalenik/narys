// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=27-293
// source=packages/ui/src/components/sidebar.tsx
// component=Sidebar
import figma from 'figma';
import { Snippet } from './snippet';

const variant = Snippet.choice('Variant', {
  sidebar: 'sidebar',
  floating: 'floating',
  inset: 'inset',
});
const collapsed = Snippet.choice('Collapsed', { False: false, True: true });
const group = Snippet.text('Group');

export default {
  id: 'sidebar',
  example: figma.code`<SidebarProvider defaultOpen={${collapsed ? 'false' : 'true'}}>
    <Sidebar variant="${variant}" collapsible="icon">
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{${group}}</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>${Snippet.child('Overview')}</SidebarMenuItem>
            <SidebarMenuItem>${Snippet.child('Files')}</SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
    <SidebarInset><SidebarTrigger /></SidebarInset>
  </SidebarProvider>`,
  imports: [
    "import { SidebarProvider, Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuItem, SidebarRail, SidebarInset, SidebarTrigger } from '@narys/ui/components/sidebar'",
  ],
  metadata: { nestable: true },
};
