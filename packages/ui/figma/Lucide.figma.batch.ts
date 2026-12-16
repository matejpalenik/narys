import figma from 'figma';

const name: string = figma.batch.component;

export default {
  id: `lucide-${name}`,
  example: figma.code`<${name} aria-hidden="true" />`,
  imports: [`import { ${name} } from 'lucide-react'`],
  metadata: { nestable: true },
};
