// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=8-47
// source=packages/ui/src/components/button.tsx
// component=Button
import figma from 'figma';
import { ButtonExample } from './button-example';
import { Snippet } from './snippet';

const variant = Snippet.choice('Variant', {
  default: 'default',
  outline: 'outline',
  ghost: 'ghost',
});
const size = Snippet.choice('Size', { default: 'default', icon: 'icon' });

const button = ButtonExample.render(variant, size, ButtonExample.state());

export default {
  id: 'button',
  example: figma.code`${button.example}`,
  imports: button.imports,
  metadata: { nestable: true },
};
