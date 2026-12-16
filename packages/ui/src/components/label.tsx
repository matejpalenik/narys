'use client';

import { Label as Primitive } from '@ui-sdk/react/label';
import * as React from 'react';
import { cn } from 'cn';

function Label({ className, ...props }: React.ComponentProps<typeof Primitive>) {
  return (
    <Primitive
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-xs leading-none select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export { Label };
