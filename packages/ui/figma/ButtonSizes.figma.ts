// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=25-217
// source=packages/ui/src/components/button.tsx
// component=Button
import figma from 'figma';
import { ButtonExample } from './button-example';
import { Snippet } from './snippet';

const size = Snippet.choice('Size', {
  xs: 'xs',
  sm: 'sm',
  lg: 'lg',
  'icon-xs': 'icon-xs',
  'icon-sm': 'icon-sm',
  'icon-lg': 'icon-lg',
});

const button = ButtonExample.render('default', size, false);

export default {
  id: 'button-sizes',
  example: figma.code`${button.example}`,
  imports: button.imports,
  metadata: { nestable: true },
};
