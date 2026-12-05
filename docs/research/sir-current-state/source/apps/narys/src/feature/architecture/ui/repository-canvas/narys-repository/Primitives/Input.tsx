import { Input as SdkInput } from '@ui-sdk/react/input';
import type { ComponentProps } from 'react';
import { Input as ShadcnInput } from '../../../../../../ui/primitives/input';
import { cn } from '../../components/ui/cn';

export function Input({ className, ...props }: Omit<ComponentProps<typeof SdkInput>, 'render'>) {
  return (
    <SdkInput {...props} render={<ShadcnInput className={cn('narys-ui-input', className)} />} />
  );
}
