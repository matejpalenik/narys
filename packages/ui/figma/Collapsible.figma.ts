// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-190
// source=packages/ui/src/components/collapsible.tsx
// component=Collapsible
import figma from 'figma';
import { Snippet } from './snippet';

const open = Snippet.choice('Open', { False: false, True: true });
const content = Snippet.text('Content');

export default {
  id: 'collapsible',
  example: figma.code`<Collapsible${open ? ' defaultOpen' : ''}>
    <CollapsibleTrigger className={buttonVariants({ variant: 'outline' })}>
      {${Snippet.text('Trigger')}}${Snippet.child('Disclosure')}
    </CollapsibleTrigger>
    <CollapsibleContent>{${content}}</CollapsibleContent>
  </Collapsible>`,
  imports: [
    "import { buttonVariants } from '@narys/ui/components/button'",
    "import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@narys/ui/components/collapsible'",
  ],
  metadata: { nestable: true },
};
