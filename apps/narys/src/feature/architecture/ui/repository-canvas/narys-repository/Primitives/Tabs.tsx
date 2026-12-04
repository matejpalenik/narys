import { TabsTab as SdkTab, TabsList as SdkTabsList } from '@ui-sdk/react/tabs';
import { cn } from '../../components/ui/cn';
import type { ComponentProps } from 'react';
import { buttonAppearance, type ButtonAppearance } from './Button';

export { Tabs, TabsPanel } from '@ui-sdk/react/tabs';

export function TabsTab({
  variant = 'ghost',
  size = 'sm',
  className,
  ...props
}: Omit<ComponentProps<typeof SdkTab>, 'className'> & ButtonAppearance) {
  return <SdkTab {...buttonAppearance({ variant, size, className })} {...props} />;
}

export function TabsList({ className, ...props }: ComponentProps<typeof SdkTabsList>) {
  return <SdkTabsList {...props} className={cn('narys-ui-tabs-list', className)} />;
}
