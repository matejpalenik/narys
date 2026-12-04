import { Card as ShadcnCard } from "../../../../../../../apps/narys/src/ui/primitives/card";
import type { ComponentProps } from "react";
import { cn } from "../../components/ui/cn";

export { CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../../../../../../apps/narys/src/ui/primitives/card";

export function Card({ className, ...props }: ComponentProps<typeof ShadcnCard>) {
  return <ShadcnCard {...props} className={cn("narys-ui-card", className)} />;
}
