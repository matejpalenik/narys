import { Search } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Input } from '../Primitives/Input';

type SearchInputProps = Pick<
  ComponentProps<typeof Input>,
  'name' | 'aria-label' | 'placeholder' | 'maxLength'
> & {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
};

export function SearchInput({ name = 'search', ...props }: SearchInputProps) {
  return (
    <div className="narys-ui-search">
      <Search size={16} aria-hidden="true" />
      <Input {...props} type="search" name={name} autoComplete="off" spellCheck={false} />
    </div>
  );
}
