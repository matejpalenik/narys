import { Button as SdkButton } from "@ui-sdk/react/button";
import { useContext, type ComponentProps, type MouseEventHandler } from "react";
import { Button as ShadcnButton } from "../../../../../../../apps/narys/src/ui/primitives/button";
import { RepositoryDesignContext } from "../../repository-design-direction";

export { buttonVariants } from "../../../../../../../apps/narys/src/ui/primitives/button";

export function Button(props: ComponentProps<typeof ShadcnButton>) {
  const direction = useContext(RepositoryDesignContext);
  if (!direction || props.asChild || !props.onClick) return <ShadcnButton {...props} />;

  const { variant, size, asChild: _asChild, ...buttonProps } = props;
  const onClick: MouseEventHandler<HTMLElement> = props.onClick;
  return <SdkButton {...buttonProps} onClick={onClick} render={<ShadcnButton variant={variant} size={size} />} />;
}
