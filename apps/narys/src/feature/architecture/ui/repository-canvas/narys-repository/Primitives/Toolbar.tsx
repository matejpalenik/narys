import { ToolbarButton as SdkButton, Toolbar as SdkToolbar } from '@ui-sdk/react/toolbar';
import { cn } from '../../components/ui/cn';
import type { ComponentProps } from 'react';
import { buttonAppearance, type ButtonAppearance } from './Button';

export function ToolbarButton({
  variant = 'ghost',
  size = 'icon-sm',
  className,
  ...props
}: Omit<ComponentProps<typeof SdkButton>, 'className'> & ButtonAppearance) {
  return <SdkButton {...buttonAppearance({ variant, size, className })} {...props} />;
}

export function Toolbar({ className, ...props }: ComponentProps<typeof SdkToolbar>) {
  return <SdkToolbar {...props} className={cn('narys-ui-toolbar', className)} />;
}
