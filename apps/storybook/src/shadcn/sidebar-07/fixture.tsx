import type { Decorator } from '@storybook/react-vite';
import {
  AudioWaveform,
  BadgeCheck,
  Bell,
  BookOpen,
  Bot,
  Command,
  CreditCard,
  Folder,
  Forward,
  Frame,
  GalleryVerticalEnd,
  LogOut,
  Map,
  PieChart,
  Settings2,
  Sparkles,
  SquareTerminal,
  Trash2,
} from 'lucide-react';
import { AppSidebar } from '@narys/ui/components/app-sidebar';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@narys/ui/components/dropdown-menu';
import { NavMain } from '@narys/ui/components/nav-main';
import { NavProjects } from '@narys/ui/components/nav-projects';
import { NavUser } from '@narys/ui/components/nav-user';
import { SidebarProvider } from '@narys/ui/components/sidebar';
import { TeamSwitcher } from '@narys/ui/components/team-switcher';
import { fn } from 'storybook/test';
import avatar from './shadcn.jpg';

export const addTeam = fn();
export const showMoreProjects = fn();

export const teams = [
  { name: 'Acme Inc', logo: GalleryVerticalEnd, plan: 'Enterprise' },
  { name: 'Acme Corp.', logo: AudioWaveform, plan: 'Startup' },
  { name: 'Evil Corp.', logo: Command, plan: 'Free' },
];

export const user = { name: 'shadcn', email: 'm@example.com', avatar, avatarFallback: 'CN' };

export const navItems = [
  {
    title: 'Playground',
    url: '#',
    icon: SquareTerminal,
    isActive: true,
    items: ['History', 'Starred', 'Settings'],
  },
  { title: 'Models', url: '#', icon: Bot, items: ['Genesis', 'Explorer', 'Quantum'] },
  {
    title: 'Documentation',
    url: '#',
    icon: BookOpen,
    items: ['Introduction', 'Get Started', 'Tutorials', 'Changelog'],
  },
  {
    title: 'Settings',
    url: '#',
    icon: Settings2,
    items: ['General', 'Team', 'Billing', 'Limits'],
  },
].map((item) => ({ ...item, items: item.items.map((title) => ({ title, url: '#' })) }));

export const projects = [
  { name: 'Design Engineering', url: '#', icon: Frame },
  { name: 'Sales & Marketing', url: '#', icon: PieChart },
  { name: 'Travel', url: '#', icon: Map },
];

export function ProjectActions() {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <Folder className="text-muted-foreground" />
          <span>View Project</span>
        </DropdownMenuItem>
        <DropdownMenuItem>
          <Forward className="text-muted-foreground" />
          <span>Share Project</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <Trash2 className="text-muted-foreground" />
          <span>Delete Project</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}

export function UserActions() {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <Sparkles /> Upgrade to Pro
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <BadgeCheck /> Account
        </DropdownMenuItem>
        <DropdownMenuItem>
          <CreditCard /> Billing
        </DropdownMenuItem>
        <DropdownMenuItem>
          <Bell /> Notifications
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}

export function ExampleAppSidebar() {
  return (
    <AppSidebar
      header={<TeamSwitcher teams={teams} onAddTeam={addTeam} />}
      footer={
        <NavUser user={user}>
          <UserActions />
        </NavUser>
      }
    >
      <NavMain items={navItems} />
      <NavProjects
        projects={projects}
        renderActions={() => <ProjectActions />}
        onMore={showMoreProjects}
      />
    </AppSidebar>
  );
}

export const withSidebarPreview: Decorator = (Story) => (
  <SidebarProvider className="min-h-0 items-start justify-center p-4">
    <div className="w-full max-w-64 bg-sidebar p-2 text-sidebar-foreground">
      <Story />
    </div>
  </SidebarProvider>
);
