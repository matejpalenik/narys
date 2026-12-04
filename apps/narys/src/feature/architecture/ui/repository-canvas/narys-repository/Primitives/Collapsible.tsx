import { CollapsibleTrigger as SdkTrigger } from '@ui-sdk/react/collapsible';
import { cn } from '../../components/ui/cn';
import type { ComponentProps } from 'react';
import { buttonAppearance, type ButtonAppearance } from './Button';

export { Collapsible, CollapsiblePanel } from '@ui-sdk/react/collapsible';

export function CollapsibleTrigger({
  variant = 'ghost',
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof SdkTrigger>, 'className'> & ButtonAppearance) {
  return (
    <SdkTrigger
      {...buttonAppearance({ variant, size, className: cn('narys-ui-disclosure', className) })}
      {...props}
    />
  );
}
