// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-144
// source=packages/ui/src/components/alert.tsx
// component=Alert
import figma from 'figma';
import { Snippet } from './snippet';

const variant = Snippet.choice('Variant', { default: 'default', destructive: 'destructive' });
const icon = figma.selectedInstance.getBoolean('Show icon') ? Snippet.child('Status') : '';

export default {
  id: 'alert',
  example: figma.code`<Alert variant="${variant}">
    ${icon}
    <AlertTitle>{${Snippet.text('Title')}}</AlertTitle>
    <AlertDescription>{${Snippet.text('Description')}}</AlertDescription>
  </Alert>`,
  imports: ["import { Alert, AlertTitle, AlertDescription } from '@narys/ui/components/alert'"],
  metadata: { nestable: true },
};
