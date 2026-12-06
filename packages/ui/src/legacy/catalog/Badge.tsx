import { Badge as ShadcnBadge } from "../components/badge";
import type { ComponentProps } from "react";
import { cn } from "#legacy-lib/utils";

type BadgeTone = "neutral" | "green" | "amber" | "red" | "blue" | "teal" | "purple" | "magenta";

type BadgeProps = ComponentProps<typeof ShadcnBadge> & { readonly tone?: BadgeTone };

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <ShadcnBadge {...props} data-tone={tone} className={cn("narys-ui-badge", className)} />;
}
