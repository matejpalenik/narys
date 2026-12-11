import { Toggle as SdkToggle } from '@ui-sdk/react/toggle';
import { cn } from '#legacy-lib/utils';
import type { ComponentProps } from 'react';
import { buttonAppearance, type ButtonAppearance } from './Button';

export function Toggle({
  variant,
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof SdkToggle>, 'className'> & ButtonAppearance) {
  return (
    <SdkToggle
      {...buttonAppearance({ variant, size, className: cn('narys-ui-toggle', className) })}
      {...props}
    />
  );
}
