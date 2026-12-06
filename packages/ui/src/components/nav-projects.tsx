'use client';

import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { Button as ButtonPrimitive } from '@ui-sdk/react/button';
import type { ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '#components/dropdown-menu';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '#components/sidebar';

/** A project destination in the sidebar. */
interface SidebarProject {
  name: string;
  url: string;
  icon: LucideIcon;
}

/** Supplies project destinations and any actions related to them. */
interface NavProjectsProps {
  projects: readonly SidebarProject[];
  renderActions?: (project: SidebarProject) => ReactNode;
  onMore?: () => void;
  label?: string;
}

/** Displays project links and their contextual menus in the expanded sidebar. */
export function NavProjects({
  projects,
  renderActions,
  onMore,
  label = 'Projects',
}: NavProjectsProps) {
  const { isMobile } = useSidebar();

  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {projects.map((project) => {
          const actions = renderActions?.(project);
          return (
            <SidebarMenuItem key={project.name}>
              <SidebarMenuButton render={<ButtonPrimitive render={<a href={project.url} />} />}>
                <project.icon aria-hidden="true" />
                <span>{project.name}</span>
              </SidebarMenuButton>
              {actions && (
                <DropdownMenu>
                  <SidebarMenuAction
                    render={<DropdownMenuTrigger aria-label={`More ${project.name} actions`} />}
                    showOnHover
                  >
                    <MoreHorizontal aria-hidden="true" />
                  </SidebarMenuAction>
                  <DropdownMenuContent
                    className="app-shell-theme w-48 rounded-lg"
                    side={isMobile ? 'bottom' : 'right'}
                    align={isMobile ? 'end' : 'start'}
                  >
                    {actions}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </SidebarMenuItem>
          );
        })}
        {onMore && (
          <SidebarMenuItem>
            <SidebarMenuButton
              aria-label="Show more projects"
              className="text-sidebar-foreground/70"
              onClick={onMore}
            >
              <MoreHorizontal aria-hidden="true" />
              <span>More</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
