// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=26-162
// source=packages/ui/src/components/skeleton.tsx
// component=Skeleton
import figma from 'figma';

export default {
  id: 'skeleton',
  example: figma.code`<Skeleton aria-hidden="true" className={skeletonClassName} />`,
  imports: ["import { Skeleton } from '@narys/ui/components/skeleton'"],
  metadata: { nestable: true },
};
