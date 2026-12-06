'use client';

import { ChevronsUpDown } from 'lucide-react';
import type { PropsWithChildren } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '#components/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#components/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '#components/sidebar';

/** The account identity shown in the sidebar. */
interface SidebarUser {
  name: string;
  email: string;
  avatar?: string;
  avatarFallback: string;
}

/** Supplies the displayed identity and account menu actions. */
interface NavUserProps extends PropsWithChildren {
  user: SidebarUser;
}

function UserIdentity({ user }: { user: SidebarUser }) {
  return (
    <>
      <Avatar className="size-8 overflow-hidden rounded-lg after:hidden" aria-hidden="true">
        {user.avatar && <AvatarImage src={user.avatar} alt="" className="rounded-none" />}
        <AvatarFallback className="rounded-lg text-foreground">
          {user.avatarFallback}
        </AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user.name}</span>
        <span className="truncate text-xs">{user.email}</span>
      </div>
    </>
  );
}

/** Renders the sidebar account button and opens the supplied account menu. */
export function NavUser({ user, children }: NavUserProps) {
  const { isMobile } = useSidebar();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <SidebarMenuButton
            render={<DropdownMenuTrigger />}
            size="lg"
            className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
          >
            <span className="sr-only">Open account menu</span>
            <UserIdentity user={user} />
            <ChevronsUpDown className="ml-auto size-4" aria-hidden="true" />
          </SidebarMenuButton>
          <DropdownMenuContent
            className="app-shell-theme min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal text-foreground">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <UserIdentity user={user} />
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            {children && <DropdownMenuSeparator />}
            {children}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
