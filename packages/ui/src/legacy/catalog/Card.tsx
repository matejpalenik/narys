import { Card as ShadcnCard } from "../components/card";
import type { ComponentProps } from "react";
import { cn } from "#legacy-lib/utils";

export { CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../components/card";

export function Card({ className, ...props }: ComponentProps<typeof ShadcnCard>) {
  return <ShadcnCard {...props} className={cn("narys-ui-card", className)} />;
}
