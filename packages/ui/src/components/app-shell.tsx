import type { PropsWithChildren, ReactNode } from 'react';
import { Separator } from '#components/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '#components/sidebar';

/** Supplies the sidebar and page content for the main application layout. */
interface AppShellProps extends PropsWithChildren {
  sidebar: ReactNode;
  breadcrumb: ReactNode;
  defaultOpen?: boolean;
}

/** Composes the sidebar, breadcrumb header, and main content from shadcn sidebar-07. */
export function AppShell({ sidebar, breadcrumb, children, defaultOpen = true }: AppShellProps) {
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      {sidebar}
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 motion-reduce:transition-none">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              decorative
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-center"
            />
            {breadcrumb}
          </div>
        </header>
        <div className="flex flex-1 flex-col gap-4 p-4 pt-0">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
