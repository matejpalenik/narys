import { Button as SdkButton } from "@ui-sdk/react/button";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { buttonVariants } from "../../../../../../../apps/narys/src/ui/primitives/button";
import { cn } from "../../components/ui/cn";

export type ButtonAppearance = VariantProps<typeof buttonVariants> & { readonly className?: string };

export function buttonAppearance({ variant = "default", size = "default", className }: ButtonAppearance = {}) {
  return {
    "data-slot": "button",
    "data-variant": variant,
    "data-size": size,
    className: cn(buttonVariants({ variant, size }), "narys-ui-button", "transition-colors", className),
  } as const;
}

export function Button({ variant, size, className, ...props }:
  Omit<ComponentProps<typeof SdkButton>, "className"> & ButtonAppearance) {
  return <SdkButton {...buttonAppearance({ variant, size, className })} {...props} />;
}
