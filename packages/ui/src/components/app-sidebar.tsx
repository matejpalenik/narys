import type { ComponentProps, ReactNode } from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
} from '#components/sidebar';

/** Supplies the team, navigation, and account sections of the sidebar. */
interface AppSidebarProps extends ComponentProps<typeof Sidebar> {
  header?: ReactNode;
  footer?: ReactNode;
}

/** Places the sidebar sections around a scrollable navigation area. */
export function AppSidebar({ header, footer, children, ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      {header && <SidebarHeader>{header}</SidebarHeader>}
      <SidebarContent>{children}</SidebarContent>
      {footer && <SidebarFooter>{footer}</SidebarFooter>}
      <SidebarRail />
    </Sidebar>
  );
}
