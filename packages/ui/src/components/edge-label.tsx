'use client';

import { Badge } from '#components/badge';

export function EdgeLabel({ label }: { readonly label: string }) {
  return (
    <Badge
      variant="outline"
      dir="auto"
      className="h-auto min-h-5 w-max max-w-64 rounded-xs border-0 bg-background px-1.5 py-0.5 text-center font-sans text-xs leading-4 font-medium whitespace-normal text-foreground [overflow-wrap:anywhere]"
    >
      {label}
    </Badge>
  );
}
