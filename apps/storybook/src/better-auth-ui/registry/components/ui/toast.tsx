'use client';

import { createToaster, Toast, ToastRegion, ToastTitle } from '@ui-sdk/react/toast';
import { cn } from 'cn';
import { CircleCheckIcon, OctagonXIcon } from 'lucide-react';

export const toast = createToaster({ duration: 4000 });

export function Toaster() {
  return (
    <ToastRegion
      toaster={toast}
      side="bottom"
      align="end"
      maxVisible={3}
      className="pointer-events-none fixed inset-x-4 bottom-4 m-0 w-auto max-w-[356px] overflow-visible border-0 bg-transparent p-0 outline-none sm:inset-s-auto sm:inset-e-6 sm:bottom-6 sm:w-[356px]"
    >
      {({ type }) => (
        <Toast
          className={cn(
            'pointer-events-auto absolute inset-e-0 bottom-0 flex w-full origin-bottom items-center gap-2 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-[0_4px_12px_#0000001a]',
            '[--stack-gap:1rem] [--stack-shift:calc(var(--toast-offset,0px)*-1+var(--toast-index)*var(--stack-gap)*-1)]',
            '[transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(-8px*var(--toast-index)+var(--toast-swipe-y,0px)))_scale(calc(1-0.05*var(--toast-index)))]',
            'transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none data-swiping:transition-none',
            'data-expanded:[transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(var(--stack-shift)+var(--toast-swipe-y,0px)))]',
            'data-starting-style:translate-y-4 data-starting-style:opacity-0 data-ending-style:translate-y-4 data-ending-style:opacity-0',
          )}
        >
          {type === 'success' && <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0" />}
          {type === 'error' && <OctagonXIcon aria-hidden="true" className="size-4 shrink-0" />}
          <ToastTitle className="text-[0.8125rem] leading-[1.4] font-medium" />
        </Toast>
      )}
    </ToastRegion>
  );
}
