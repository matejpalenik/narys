import { Button as SdkButton } from '@ui-sdk/react/button';
import { useContext, type ComponentProps, type MouseEventHandler } from 'react';
import { Button as ShadcnButton } from '../components/button';
import { RepositoryDesignContext } from '../workspace/repository-canvas/repository-design-direction';

export { buttonVariants } from '../components/button';

export function Button(props: ComponentProps<typeof ShadcnButton>) {
  const direction = useContext(RepositoryDesignContext);
  if (!direction || props.asChild || !props.onClick) return <ShadcnButton {...props} />;

  const {
    variant,
    size,
    asChild: _asChild,
    style,
    className,
    disabled,
    type,
    ...buttonProps
  } = props;
  const onClick: MouseEventHandler<HTMLElement> = props.onClick;
  return (
    <SdkButton
      {...buttonProps}
      {...(style === undefined ? {} : { style })}
      {...(className === undefined ? {} : { className })}
      {...(disabled === undefined ? {} : { disabled })}
      {...(type === undefined ? {} : { type })}
      onClick={onClick}
      render={<ShadcnButton variant={variant} size={size} />}
    />
  );
}
