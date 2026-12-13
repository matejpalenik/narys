"use client"

import type { TwoFactorAuthClient } from "@better-auth-ui/core/plugins/two-factor"
import { useAuth, useAuthPlugin } from "@better-auth-ui/react"
import { useDisableTwoFactor } from "@better-auth-ui/react/plugins/two-factor"
import { ShieldAlert } from "lucide-react"
import { toast } from "@narys/ui/components/toast"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle
} from "@narys/ui/components/alert-dialog"
import { Field, FieldError, FieldLabel } from "@narys/ui/components/field"
import { Input } from "@narys/ui/components/input"
import { twoFactorPlugin } from "@better-auth-ui/core/plugins/two-factor"
import { useTwoFactorPasswordRequirement } from "../../../lib/auth/use-two-factor-password"
import { useAuthForm } from "../auth-form"

export type DisableTwoFactorDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Confirm turning two-factor off.
 *
 * @param open - Whether the dialog is open.
 * @param onOpenChange - Called when the dialog requests an open state change.
 */
export function DisableTwoFactorDialog({
  open,
  onOpenChange
}: DisableTwoFactorDialogProps) {
  const { authClient, localization } = useAuth<TwoFactorAuthClient>()
  const { localization: twoFactorLocalization } = useAuthPlugin(twoFactorPlugin)
  const { isPending: isResolvingPasswordRequirement, requiresPassword } =
    useTwoFactorPasswordRequirement()

  const { mutateAsync: disableTwoFactor, isPending: isDisabling } =
    useDisableTwoFactor(authClient, {
      onSuccess: () => {
        toast.success(twoFactorLocalization.twoFactorDisabled)
        onOpenChange(false)
      }
    })

  const isPending = isDisabling || isResolvingPasswordRequirement

  const form = useAuthForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) =>
      disableTwoFactor(requiresPassword ? { password: value.password } : {})
  })

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <form.AppForm>
          <form.AuthFormRoot className="flex flex-col gap-6">
            <AlertDialogHeader>
              <AlertDialogMedia className="bg-destructive/10 text-danger dark:bg-destructive/20 dark:text-danger">
                <ShieldAlert />
              </AlertDialogMedia>

              <AlertDialogTitle>
                {twoFactorLocalization.disableTwoFactor}
              </AlertDialogTitle>

              <AlertDialogDescription>
                {requiresPassword
                  ? twoFactorLocalization.passwordConfirmation
                  : twoFactorLocalization.twoFactorDescription}
              </AlertDialogDescription>
            </AlertDialogHeader>

            {requiresPassword && (
              <form.AppField name="password">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="disable-two-factor-password">
                      {localization.auth.password}
                    </FieldLabel>

                    <Input
                      id="disable-two-factor-password"
                      name={field.name}
                      type="password"
                      autoComplete="current-password"
                      required
                      placeholder={localization.auth.passwordPlaceholder}
                      disabled={isPending}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onValueChange={(nextValue) => {
                        field.handleChange(nextValue)
                      }}
                    />

                    <FieldError />
                  </Field>
                )}
              </form.AppField>
            )}

            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>
                {localization.settings.cancel}
              </AlertDialogCancel>

              <form.AuthFormSubmitButton
                isPending={isPending}
                variant="destructive"
                disabled={isPending}
              >
                {twoFactorLocalization.disableTwoFactor}
              </form.AuthFormSubmitButton>
            </AlertDialogFooter>
          </form.AuthFormRoot>
        </form.AppForm>
      </AlertDialogContent>
    </AlertDialog>
  )
}
