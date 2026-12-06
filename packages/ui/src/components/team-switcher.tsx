'use client';

import { ChevronsUpDown, Plus, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '#components/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '#components/sidebar';

/** The identity and plan for a team selectable in the sidebar. */
interface SidebarTeam {
  name: string;
  logo: LucideIcon;
  plan: string;
}

/** Supplies available teams and optional callbacks for team actions. */
interface TeamSwitcherProps {
  teams: readonly SidebarTeam[];
  onTeamChange?: (team: SidebarTeam) => void;
  onAddTeam?: () => void;
}

/** Displays the selected team and lets the user choose another team. */
export function TeamSwitcher({ teams, onTeamChange, onAddTeam }: TeamSwitcherProps) {
  const { isMobile } = useSidebar();
  const [selectedName, setSelectedName] = useState<string>();
  const activeTeam = teams.find((team) => team.name === selectedName) ?? teams[0];

  if (!activeTeam) return null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <SidebarMenuButton
            render={<DropdownMenuTrigger />}
            size="lg"
            className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
          >
            <span className="sr-only">Switch team</span>
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <activeTeam.logo className="size-4" aria-hidden="true" />
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{activeTeam.name}</span>
              <span className="truncate text-xs">{activeTeam.plan}</span>
            </div>
            <ChevronsUpDown className="ml-auto" aria-hidden="true" />
          </SidebarMenuButton>
          <DropdownMenuContent
            className="app-shell-theme min-w-56 rounded-lg"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                Teams
              </DropdownMenuLabel>
              {teams.map((team, index) => (
                <DropdownMenuItem
                  key={team.name}
                  value={team.name}
                  label={team.name}
                  onSelect={() => {
                    setSelectedName(team.name);
                    onTeamChange?.(team);
                  }}
                  className="gap-2 p-2"
                >
                  <div className="flex size-6 items-center justify-center rounded-md border">
                    <team.logo className="size-3.5 shrink-0" aria-hidden="true" />
                  </div>
                  {team.name}
                  <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            {onAddTeam && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem className="gap-2 p-2" onSelect={onAddTeam}>
                    <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                      <Plus className="size-4" aria-hidden="true" />
                    </div>
                    <div className="font-medium text-muted-foreground">Add team</div>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
