'use client';

import * as CalendarPrimitive from '@ui-sdk/react/calendar';
import { cn } from 'cn';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { buttonVariants } from './button';

function Calendar({ className, ...props }: ComponentProps<typeof CalendarPrimitive.Calendar>) {
  const navigationClass = cn(
    buttonVariants({ variant: 'ghost', size: 'icon' }),
    'size-(--cell-size) p-0 select-none data-disabled:opacity-50',
  );

  return (
    <CalendarPrimitive.Calendar
      showOutsideDays
      deselectable
      monthFormat="short"
      weekdayFormat="two-letter"
      className={cn(
        'group/calendar w-fit bg-background p-2 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(7)] in-data-[slot=popover-content]:bg-transparent',
        className,
      )}
      {...props}
    >
      <CalendarPrimitive.CalendarGrid className="w-full border-collapse">
        <caption className="relative h-(--cell-size) px-(--cell-size)">
          <CalendarPrimitive.CalendarHeading className="sr-only" />
          <div className="absolute inset-x-0 top-0 flex justify-between">
            <CalendarPrimitive.CalendarPrevious className={navigationClass}>
              <ChevronLeftIcon className="size-4 rtl:rotate-180" aria-hidden="true" />
            </CalendarPrimitive.CalendarPrevious>
            <CalendarPrimitive.CalendarNext className={navigationClass}>
              <ChevronRightIcon className="size-4 rtl:rotate-180" aria-hidden="true" />
            </CalendarPrimitive.CalendarNext>
          </div>
          <div className="relative flex h-full items-center justify-center gap-1.5">
            <CalendarCaptionSelect month />
            <CalendarCaptionSelect />
          </div>
        </caption>
        <CalendarPrimitive.CalendarWeekdays className="[&>tr]:flex">
          {(index) => (
            <CalendarPrimitive.CalendarWeekday
              index={index}
              className="flex-1 rounded-(--cell-radius) text-[0.8rem] font-normal text-muted-foreground select-none"
            />
          )}
        </CalendarPrimitive.CalendarWeekdays>
        <CalendarPrimitive.CalendarWeeks className="[&>tr]:mt-2 [&>tr]:flex [&>tr>td]:flex-1">
          {(cell) => (
            <CalendarPrimitive.CalendarDay
              value={cell.date}
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon' }),
                'size-(--cell-size) rounded-(--cell-radius) p-0 font-normal outline-none data-outside:text-muted-foreground data-today:bg-muted data-[selected]:bg-primary data-[selected]:text-primary-foreground',
              )}
            />
          )}
        </CalendarPrimitive.CalendarWeeks>
      </CalendarPrimitive.CalendarGrid>
    </CalendarPrimitive.Calendar>
  );
}

function CalendarCaptionSelect({ month = false }: { month?: boolean }) {
  const Select = month ? CalendarPrimitive.CalendarMonthSelect : CalendarPrimitive.CalendarYearSelect;

  return (
    <Select
      aria-label={month ? 'Month' : 'Year'}
      className="absolute inset-0 w-full opacity-0"
      render={(props, state) => (
        <span data-slot="calendar-caption-select" className="relative rounded-(--cell-radius) has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
          <select {...props} />
          <span aria-hidden="true" className="flex items-center gap-1 text-sm font-medium select-none">
            {state.options.find((option) => option.value === state.value)?.label ?? state.value}
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          </span>
        </span>
      )}
    />
  );
}

export { Calendar };
