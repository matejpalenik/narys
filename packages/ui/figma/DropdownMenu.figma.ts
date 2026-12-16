// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=27-162
// source=packages/ui/src/components/dropdown-menu.tsx
// component=DropdownMenu
import figma from 'figma';
import { Snippet } from './snippet';

export default {
  id: 'dropdown-menu',
  example: figma.code`<DropdownMenu onAction={onAction}>
    <DropdownMenuTrigger className={buttonVariants({ variant: 'outline' })}>{triggerLabel}</DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{${Snippet.text('Group')}}</DropdownMenuLabel>
        ${Snippet.child('Rename')}
        ${Snippet.child('Duplicate')}
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>`,
  imports: [
    "import { buttonVariants } from '@narys/ui/components/button'",
    "import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel } from '@narys/ui/components/dropdown-menu'",
  ],
  metadata: { nestable: true },
};
