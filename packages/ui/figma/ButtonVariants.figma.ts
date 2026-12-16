// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=25-193
// source=packages/ui/src/components/button.tsx
// component=Button
import figma from 'figma';
import { ButtonExample } from './button-example';
import { Snippet } from './snippet';

const variant = Snippet.choice('Variant', {
  secondary: 'secondary',
  destructive: 'destructive',
  link: 'link',
});
const size = Snippet.choice('Size', { default: 'default', icon: 'icon' });

const button = ButtonExample.render(variant, size, ButtonExample.state());

export default {
  id: 'button-variants',
  example: figma.code`${button.example}`,
  imports: button.imports,
  metadata: { nestable: true },
};
