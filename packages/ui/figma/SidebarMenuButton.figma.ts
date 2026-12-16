// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-243
// source=packages/ui/src/components/sidebar.tsx
// component=SidebarMenuButton
import figma from 'figma';
import { SelectedIcon } from './selected-icon';
import { Snippet } from './snippet';

const active = Snippet.choice('Active', { False: false, True: true });
const collapsed = Snippet.choice('Collapsed', { False: false, True: true });
const icon = SelectedIcon.render();
// In the collapsed Files row Figma retains the hidden Overview default.
// Resolve its accessible name from the destination, not the invisible text.
const name = figma.selectedInstance.name;
const destination = name === 'Overview' || name === 'Files' ? JSON.stringify(name) : undefined;
const href = destination ? `navigationHref(${destination})` : 'itemHref';
const label = collapsed
  ? destination
    ? `navigationLabel(${destination})`
    : 'itemLabel'
  : Snippet.text('Label');

export default {
  id: 'sidebar-menu-button',
  example: figma.code`<SidebarMenuButton
    render={<ButtonPrimitive render={<a href={${href}} />} />}
    tooltip={${label}} aria-label={${label}}${active ? ' isActive aria-current="page"' : ''}
  >
    ${icon.example}
    <span>{${label}}</span>
  </SidebarMenuButton>`,
  imports: [
    "import { Button as ButtonPrimitive } from '@ui-sdk/react/button'",
    "import { SidebarMenuButton } from '@narys/ui/components/sidebar'",
    icon.statement,
  ],
  metadata: { nestable: true },
};
