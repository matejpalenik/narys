import {
  SegmentedControlItem as SdkItem,
  SegmentedControl as SdkSegmentedControl,
} from '@ui-sdk/react/segmented-control';
import { cn } from '../../components/ui/cn';
import type { ComponentProps } from 'react';
import { buttonAppearance, type ButtonAppearance } from './Button';

export function SegmentedControlItem({
  variant = 'ghost',
  size = 'sm',
  className,
  ...props
}: Omit<ComponentProps<typeof SdkItem>, 'className'> & ButtonAppearance) {
  return <SdkItem {...buttonAppearance({ variant, size, className })} {...props} />;
}

export function SegmentedControl({
  className,
  ...props
}: ComponentProps<typeof SdkSegmentedControl>) {
  return <SdkSegmentedControl {...props} className={cn('narys-ui-segmented-control', className)} />;
}
