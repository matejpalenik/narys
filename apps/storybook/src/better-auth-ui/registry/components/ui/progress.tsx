"use client"

import * as React from "react"
import { cn } from "cn"
import { Progress as ProgressPrimitive, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress"

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive>) {
  return (
    <ProgressPrimitive value={value}
      className={cn(
        "relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted",
        className
      )}
      {...props}
    >
      <ProgressTrack className="size-full">
        <ProgressIndicator className="h-full bg-primary transition-all" />
      </ProgressTrack>
    </ProgressPrimitive>
  )
}

export { Progress }
