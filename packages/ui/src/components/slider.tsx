'use client';

import * as React from 'react';
import {
  SliderControl,
  SliderIndicator,
  Slider as SliderRoot,
  SliderThumb,
  SliderTrack,
} from '@ui-sdk/react/slider';
import { cn } from 'cn';

function Slider({
  className,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderRoot>) {
  const { defaultValue, value } = props;
  const initial = value ?? defaultValue ?? min;
  const thumbs = Array.isArray(initial) ? initial : [initial];
  const identity = React.useId();

  return (
    <SliderRoot
      className={cn('data-horizontal:w-full data-vertical:h-full', className)}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderControl className="relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderTrack className="relative grow overflow-hidden rounded-none bg-muted select-none data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1">
          <SliderIndicator className="bg-action select-none data-horizontal:h-full data-vertical:w-full" />
        </SliderTrack>
        {Array.from({ length: thumbs.length }, (_, index) => (
          <SliderThumb
            key={identity + '-thumb-' + index}
            index={index}
            aria-label={props['aria-label']}
            aria-labelledby={props['aria-labelledby']}
            aria-invalid={props['aria-invalid']}
            className="relative block size-3 shrink-0 rounded-none border border-ring bg-background ring-ring transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-2 focus-visible:ring-2 focus-visible:outline-hidden active:ring-2 disabled:pointer-events-none disabled:opacity-50"
          />
        ))}
      </SliderControl>
    </SliderRoot>
  );
}

export { Slider };
