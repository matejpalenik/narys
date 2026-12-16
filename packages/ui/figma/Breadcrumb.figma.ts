// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-165
// source=packages/ui/src/components/breadcrumb.tsx
// component=Breadcrumb
import figma from 'figma';
import { Snippet } from './snippet';

export default {
  id: 'breadcrumb',
  example: figma.code`<Breadcrumb>
    <BreadcrumbList>
      <BreadcrumbItem><BreadcrumbLink href={rootHref}>{${Snippet.text('Root')}}</BreadcrumbLink></BreadcrumbItem>
      <BreadcrumbSeparator>${Snippet.child('Separator 1')}</BreadcrumbSeparator>
      <BreadcrumbItem><BreadcrumbLink href={parentHref}>{${Snippet.text('Parent')}}</BreadcrumbLink></BreadcrumbItem>
      <BreadcrumbSeparator>${Snippet.child('Separator 2')}</BreadcrumbSeparator>
      <BreadcrumbItem><BreadcrumbPage>{${Snippet.text('Current')}}</BreadcrumbPage></BreadcrumbItem>
    </BreadcrumbList>
  </Breadcrumb>`,
  imports: [
    "import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage, BreadcrumbSeparator } from '@narys/ui/components/breadcrumb'",
  ],
  metadata: { nestable: true },
};
