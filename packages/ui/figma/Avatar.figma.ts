// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-159
// source=packages/ui/src/components/avatar.tsx
// component=Avatar
import figma from 'figma';
import { Snippet } from './snippet';

const size = Snippet.choice('Size', { sm: 'sm', default: 'default', lg: 'lg' });
const image = Snippet.choice('Content', { Fallback: false, Image: true });
const initials = Snippet.text('Initials');

export default {
  id: 'avatar',
  example: figma.code`<Avatar size="${size}">
    ${image ? figma.code`<AvatarImage src={avatarUrl} alt={avatarAlt} />` : ''}
    <AvatarFallback>{${initials}}</AvatarFallback>
  </Avatar>`,
  imports: [
    image
      ? "import { Avatar, AvatarFallback, AvatarImage } from '@narys/ui/components/avatar'"
      : "import { Avatar, AvatarFallback } from '@narys/ui/components/avatar'",
  ],
  metadata: { nestable: true },
};
