// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-210
// source=packages/ui/src/components/dropdown-menu.tsx
// component=DropdownMenuItem
import figma from 'figma';
import { Snippet } from './snippet';

const variant = Snippet.choice('Variant', { default: 'default', destructive: 'destructive' });
const disabled = Snippet.choice('State', { Rest: false, Focus: false, Disabled: true });
// Match the existing SelectAction story by layer identity. Never derive action IDs from translated labels.
const name = figma.selectedInstance.name;
const value = name === 'Rename' ? '"rename"' : name === 'Duplicate' ? '"duplicate"' : 'actionValue';

export default {
  id: 'dropdown-menu-item',
  example: figma.code`<DropdownMenuItem value={${value}} variant="${variant}"${disabled ? ' disabled' : ''}>{${Snippet.text('Label')}}</DropdownMenuItem>`,
  imports: ["import { DropdownMenuItem } from '@narys/ui/components/dropdown-menu'"],
  metadata: { nestable: true },
};
