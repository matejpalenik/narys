'use client';

import { ChevronRight, type LucideIcon } from 'lucide-react';
import { Button as ButtonPrimitive } from '@ui-sdk/react/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#components/collapsible';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '#components/sidebar';

/** A primary destination or an expandable group of related destinations. */
interface NavMainItem {
  title: string;
  url: string;
  icon?: LucideIcon;
  isActive?: boolean;
  items?: readonly { title: string; url: string }[];
}

/** Supplies the primary navigation items and heading. */
interface NavMainProps {
  items: readonly NavMainItem[];
  label?: string;
}

/** Renders primary navigation with keyboard-operable groups. */
export function NavMain({ items, label = 'Platform' }: NavMainProps) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map(({ title, url, icon: Icon, isActive, items: links }) =>
          links?.length ? (
            <Collapsible
              key={title}
              render={<SidebarMenuItem />}
              defaultOpen={isActive ?? false}
              className="group/collapsible"
            >
              <SidebarMenuButton render={<CollapsibleTrigger />} tooltip={title}>
                {Icon && <Icon aria-hidden="true" />}
                <span>{title}</span>
                <ChevronRight
                  className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </SidebarMenuButton>
              <CollapsibleContent>
                <SidebarMenuSub>
                  {links.map((link) => (
                    <SidebarMenuSubItem key={link.title}>
                      <SidebarMenuSubButton href={link.url}>
                        <span>{link.title}</span>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              </CollapsibleContent>
            </Collapsible>
          ) : (
            <SidebarMenuItem key={title}>
              <SidebarMenuButton
                render={<ButtonPrimitive render={<a href={url} />} />}
                tooltip={title}
                isActive={isActive ?? false}
              >
                {Icon && <Icon aria-hidden="true" />}
                <span>{title}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ),
        )}
      </SidebarMenu>
    </SidebarGroup>
  );
}
