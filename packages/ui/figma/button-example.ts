import figma from 'figma';
import { SelectedIcon } from './selected-icon';
import { Snippet } from './snippet';

export class ButtonExample {
  static state(): boolean {
    return Snippet.choice('State', {
      Rest: false,
      Hover: false,
      Focus: false,
      Pressed: false,
      Disabled: true,
    });
  }

  static render(
    variant: string,
    size: string,
    disabled: boolean,
  ): {
    example: figma.TemplateStringResult;
    imports: string[];
  } {
    const imports = ["import { Button } from '@narys/ui/components/button'"];
    const attributes = figma.code`variant="${variant}" size="${size}"${disabled ? ' disabled' : ''}`;
    if (!size.startsWith('icon')) {
      return {
        imports,
        example: figma.code`<Button ${attributes}>{${Snippet.text('Label')}}</Button>`,
      };
    }

    const icon = SelectedIcon.render();
    return {
      imports: [...imports, icon.statement],
      example: figma.code`<Button ${attributes} aria-label={actionLabel}>${icon.example}</Button>`,
    };
  }
}
