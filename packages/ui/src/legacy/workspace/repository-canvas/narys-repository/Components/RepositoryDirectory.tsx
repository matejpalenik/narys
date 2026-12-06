import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '../Primitives/Collapsible';
import type { ReactNode } from 'react';
import { ChevronRight, Folder } from 'lucide-react';

export function RepositoryDirectory({
  name,
  children,
}: {
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <li>
      <Collapsible>
        <CollapsibleTrigger className="repository-directory">
          <ChevronRight size={14} aria-hidden="true" />
          <Folder size={14} aria-hidden="true" />
          <span dir="ltr" translate="no">
            {name}
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel>{children}</CollapsiblePanel>
      </Collapsible>
    </li>
  );
}
