import { Button as SdkButton } from '@ui-sdk/react/button';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { buttonVariants } from '../../../../components/button';
import { cn } from '#legacy-lib/utils';

export type ButtonAppearance = {
  readonly variant?: VariantProps<typeof buttonVariants>['variant'] | undefined;
  readonly size?: VariantProps<typeof buttonVariants>['size'] | undefined;
  readonly className?: string | undefined;
};

class ButtonPresentation {
  private constructor() {}

  public static from(
    this: void,
    { variant = 'default', size = 'default', className }: ButtonAppearance = {},
  ): {
    readonly 'data-slot': 'button';
    readonly 'data-variant': Exclude<ButtonAppearance['variant'], undefined>;
    readonly 'data-size': Exclude<ButtonAppearance['size'], undefined>;
    readonly className: string;
  } {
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
}

export const buttonAppearance = ButtonPresentation.from;

export function Button({
  variant,
  size,
  className,
  ...props
}: Omit<ComponentProps<typeof SdkButton>, 'className'> & ButtonAppearance) {
  return <SdkButton {...buttonAppearance({ variant, size, className })} {...props} />;
}
