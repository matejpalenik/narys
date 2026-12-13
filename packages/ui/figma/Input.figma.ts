// url=https://www.figma.com/design/cJdCzvYlJVrjKhQux3pw1E/Narys-Design-System?node-id=8-48
// source=packages/ui/src/components/input.tsx
// component=Input
import figma from 'figma';
import { Snippet } from './snippet';

const filled = Snippet.choice('Content', { Placeholder: false, Value: true });
const content = filled
  ? figma.code`defaultValue={${Snippet.text('Value')}}`
  : figma.code`placeholder={${Snippet.text('Placeholder')}}`;
const state = Snippet.choice('State', {
  Rest: '',
  Focus: '',
  Invalid: 'invalid',
  Disabled: 'disabled',
});
const invalid = state === 'invalid';

export default {
  id: 'input',
  example: figma.code`<>
    <label htmlFor={fieldId}>{fieldLabel}</label>
    <Input id={fieldId} type="text" ${content}${invalid ? ' aria-invalid="true" aria-describedby={errorId}' : ''}${state === 'disabled' ? ' disabled' : ''} />
    ${invalid ? figma.code`<span id={errorId}>{errorMessage}</span>` : ''}
  </>`,
  imports: ["import { Input } from '@narys/ui/components/input'"],
  metadata: { nestable: true },
};
