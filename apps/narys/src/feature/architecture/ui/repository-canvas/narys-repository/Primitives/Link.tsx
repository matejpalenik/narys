import { Button as SdkButton } from '@ui-sdk/react/button';
import type { ComponentProps } from 'react';
import { cn } from '../../components/ui/cn';
import { buttonAppearance, type ButtonAppearance } from './Button';

type LinkProps = Pick<
  ComponentProps<'a'>,
  'href' | 'target' | 'rel' | 'title' | 'children' | 'aria-label'
> &
  ButtonAppearance & { readonly unstyled?: boolean | undefined };

export function Link({
  href,
  target,
  rel,
  variant = 'link',
  size,
  unstyled,
  className,
  ...props
}: LinkProps) {
  const appearance = unstyled
    ? { className: cn('narys-ui-button', className) }
    : buttonAppearance({ variant, size, className });
  return (
    <SdkButton {...appearance} {...props} render={<a href={href} target={target} rel={rel} />} />
  );
}
