"use client"

import * as React from "react"
import * as OTPInputPrimitive from "@ui-sdk/react/otp-input"
import { cn } from "cn"

import { MinusIcon } from "lucide-react"

function InputOTP({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInput> & {
  containerClassName?: string
}) {
  return (
    <OTPInputPrimitive.OTPInput
      spellCheck={false}
      className={cn(
        "flex items-center has-disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        containerClassName,
        className
      )}
      {...props}
    />
  )
}

function InputOTPGroup({
  className,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputGroup>) {
  return (
    <OTPInputPrimitive.OTPInputGroup
      className={cn(
        "flex items-center rounded-lg has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 dark:has-aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

function InputOTPSlot({
  className,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputSlot>) {
  return (
    <OTPInputPrimitive.OTPInputSlot
      className={cn(
        "relative flex size-8 items-center justify-center border-y border-r border-input text-sm transition-all outline-none first:rounded-l-lg first:border-l last:rounded-r-lg aria-invalid:border-destructive data-active:z-10 data-active:border-ring data-active:ring-3 data-active:ring-ring/50 data-active:aria-invalid:border-destructive data-active:aria-invalid:ring-destructive/20 dark:bg-input/30 dark:data-active:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    >
      {(state) => (
        <>
          {state.char}
          {state.hasFakeCaret && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
            </div>
          )}
        </>
      )}
    </OTPInputPrimitive.OTPInputSlot>
  )
}

function InputOTPSeparator({
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputSeparator>) {
  return (
    <OTPInputPrimitive.OTPInputSeparator
      className="flex items-center [&_svg:not([class*='size-'])]:size-4"
      {...props}
    >
      <MinusIcon />
    </OTPInputPrimitive.OTPInputSeparator>
  )
}

export {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  InputOTPSeparator,
}
