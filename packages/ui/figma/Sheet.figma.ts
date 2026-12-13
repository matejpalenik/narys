// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=27-344
// source=packages/ui/src/components/sheet.tsx
// component=Sheet
import figma from 'figma';
import { Snippet } from './snippet';

const side = Snippet.choice('Side', { right: 'right', left: 'left', top: 'top', bottom: 'bottom' });
const showClose = figma.selectedInstance.getBoolean('Show close button');
// SheetContent renders the top close button. The footer has its own action.
const close = Snippet.child('Close sheet');

export default {
  id: 'sheet',
  example: figma.code`<Sheet>
    <SheetTrigger className={buttonVariants({ variant: 'outline' })}>{triggerLabel}</SheetTrigger>
    <SheetContent side="${side}" showCloseButton={${showClose ? 'true' : 'false'}}>
      <SheetHeader>
        <SheetTitle>{${Snippet.text('Title')}}</SheetTitle>
        <SheetDescription>{${Snippet.text('Description')}}</SheetDescription>
      </SheetHeader>
      <SheetFooter><SheetClose render={${close}} /></SheetFooter>
    </SheetContent>
  </Sheet>`,
  imports: [
    "import { buttonVariants } from '@narys/ui/components/button'",
    "import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter, SheetClose } from '@narys/ui/components/sheet'",
  ],
  metadata: { nestable: true },
};
