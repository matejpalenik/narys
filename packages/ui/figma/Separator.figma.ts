// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=8-49
// source=packages/ui/src/components/separator.tsx
// component=Separator
import figma from 'figma';
import { Snippet } from './snippet';

const orientation = Snippet.choice('Orientation', {
  horizontal: 'horizontal',
  vertical: 'vertical',
});

export default {
  id: 'separator',
  example: figma.code`<Separator orientation="${orientation}" />`,
  imports: ["import { Separator } from '@narys/ui/components/separator'"],
  metadata: { nestable: true },
};
