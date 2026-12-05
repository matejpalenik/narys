import { PopoverContent as SdkContent, PopoverTrigger as SdkTrigger } from '@ui-sdk/react/popover';
import type { ComponentProps } from 'react';
import { cn } from '../../components/ui/cn';
import { buttonAppearance, type ButtonAppearance } from './Button';

export { Popover, PopoverClose, PopoverTitle } from '@ui-sdk/react/popover';

export function PopoverTrigger({
  variant = 'outline',
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof SdkTrigger>, 'className'> & ButtonAppearance) {
  return <SdkTrigger {...buttonAppearance({ variant, size, className })} {...props} />;
}

export function PopoverContent({ className, ...props }: ComponentProps<typeof SdkContent>) {
  return <SdkContent {...props} className={cn('narys-ui-popover', className)} />;
}
