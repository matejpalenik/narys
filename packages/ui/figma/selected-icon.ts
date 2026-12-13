import figma from 'figma';
import { components } from './Lucide.figma.batch.json';

export class SelectedIcon {
  static render(): {
    example: figma.ResultSection[] | figma.TemplateStringResult;
    statement: string;
  } {
    const swap = figma.selectedInstance.getInstanceSwap('Icon');
    const id = figma.selectedInstance.getPropertyValue('Icon');
    const icon =
      typeof id === 'string' &&
      components.find(({ url }) => url.endsWith(`?node-id=${id.replace(':', '-')}`));
    if (!icon) throw new Error('Expected a published Narys Lucide icon');

    // Code Connect carries direct imports up one level. Expose the icon to the parent as well.
    // A variant preview can retain a text-only layer tree but still supply the selected swap ID.
    return {
      statement: `import { ${icon.component} } from 'lucide-react'`,
      example:
        swap?.type === 'INSTANCE'
          ? swap.executeTemplate().example
          : figma.code`<${icon.component} aria-hidden="true" />`,
    };
  }
}
