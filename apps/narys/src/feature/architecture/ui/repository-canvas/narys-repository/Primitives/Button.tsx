import { Button as SdkButton } from '@ui-sdk/react/button';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { buttonVariants } from '../../../../../../ui/primitives/button';
import { cn } from '../../components/ui/cn';

export type ButtonAppearance = {
  readonly variant?: VariantProps<typeof buttonVariants>['variant'] | undefined;
  readonly size?: VariantProps<typeof buttonVariants>['size'] | undefined;
  readonly className?: string | undefined;
};

export function buttonAppearance({
  variant = 'default',
  size = 'default',
  className,
}: ButtonAppearance = {}) {
  return {
    'data-slot': 'button',
    'data-variant': variant,
    'data-size': size,
    className: cn(
      buttonVariants({ variant, size }),
      'narys-ui-button',
      'transition-colors',
      className,
    ),
  } as const;
}

export function Button({
  variant,
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof SdkButton>, 'className'> & ButtonAppearance) {
  return <SdkButton {...buttonAppearance({ variant, size, className })} {...props} />;
}
