'use client';

import { Slider as SliderPrimitive, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import { cn } from 'cn';
import type { ComponentProps } from 'react';

function Slider({
  className,
  defaultValue,
  value,
  'aria-labelledby': labelledBy,
  'aria-invalid': invalid,
  ...props
}: ComponentProps<typeof SliderPrimitive>) {
  const initialValue = value ?? defaultValue;
  const thumbCount = Array.isArray(initialValue) ? initialValue.length : 1;

  return (
    <SliderPrimitive
      aria-invalid={invalid}
      aria-labelledby={labelledBy}
      className={cn('data-horizontal:w-full data-vertical:h-full', className)}
      defaultValue={defaultValue}
      value={value}
      {...props}
    >
      <SliderControl className="relative flex touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:flex-col">
        <SliderTrack className="relative grow rounded-full bg-muted data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1">
          <SliderIndicator className="rounded-full bg-primary select-none data-horizontal:h-full data-vertical:w-full" />
          {Array.from({ length: thumbCount }, (_, index) => (
            <SliderThumb
              key={index}
              index={index}
              aria-invalid={invalid}
              aria-labelledby={labelledBy}
              className="relative block size-3 shrink-0 rounded-full border border-ring bg-white ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 has-focus-visible:ring-3 active:ring-3 disabled:pointer-events-none disabled:opacity-50"
            />
          ))}
        </SliderTrack>
      </SliderControl>
    </SliderPrimitive>
  );
}

export { Slider };
