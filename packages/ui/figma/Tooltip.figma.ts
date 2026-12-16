// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-193
// source=packages/ui/src/components/tooltip.tsx
// component=Tooltip
import figma from 'figma';
import { Snippet } from './snippet';

export default {
  id: 'tooltip',
  example: figma.code`<Tooltip>
    <TooltipTrigger className={buttonVariants({ variant: 'outline' })}>{triggerLabel}</TooltipTrigger>
    <TooltipContent>{${Snippet.text('Hint')}}</TooltipContent>
  </Tooltip>`,
  imports: [
    "import { buttonVariants } from '@narys/ui/components/button'",
    "import { Tooltip, TooltipTrigger, TooltipContent } from '@narys/ui/components/tooltip'",
  ],
  metadata: { nestable: true },
};
