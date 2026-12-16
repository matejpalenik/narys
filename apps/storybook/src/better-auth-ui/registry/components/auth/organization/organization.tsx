"use client"

import type {
  OrganizationAuthClient,
  OrganizationView
} from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthenticate, useAuthPlugin } from "@better-auth-ui/react"
import {
  useActiveOrganization,
  useHasPermission
} from "@better-auth-ui/react/plugins/organization"
import {
  ShieldCheck as RolesIcon,
  Settings as SettingsIcon,
  UsersRound as TeamsIcon,
  User2 as UserIcon
} from "lucide-react"
import { useEffect, useMemo } from "react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@narys/ui/components/tabs"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { cn } from "cn"
import { OrganizationPeople } from "./organization-people"
import { OrganizationRoles } from "./organization-roles"
import { OrganizationSettings } from "./organization-settings"
import { OrganizationTeams } from "./organization-teams"

export type OrganizationProps = {
  className?: string
  hideNav?: boolean
  path?: string
  /** @remarks `OrganizationView` */
  view?: OrganizationView | (string & Record<never, never>)
}

/**
 * Organization management shell: tabs for profile / danger zone and for
 * people (members / invitations). Path segments come from
 * `useAuthPlugin(organizationPlugin).viewPaths.organization`.
 */
export function Organization({
  className,
  hideNav,
  path,
  view
}: OrganizationProps) {
  if (!view && !path) {
    throw new Error("[Better Auth UI] Either `view` or `path` must be provided")
  }

  const { authClient, basePaths, localization, navigate, plugins } =
    useAuth<OrganizationAuthClient>()
  useAuthenticate(authClient)

  const {
    localization: organizationLocalization,
    viewPaths: organizationViewPaths,
    slug,
    slugPrefix,
    teams,
    dynamicAccessControl
  } = useAuthPlugin(organizationPlugin)

  const { data: activeOrganization, isPending } =
    useActiveOrganization(authClient)
  const extensionTabs = useMemo(
    () => plugins.flatMap((plugin) => plugin.organizationTabs ?? []),
    [plugins]
  )
  const rolesEnabled = dynamicAccessControl?.enabled === true
  const canReadRoles = useHasPermission(authClient, {
    organizationId: activeOrganization?.id,
    permissions: { ac: ["read"] },
    enabled: rolesEnabled && Boolean(activeOrganization?.id)
  })

  useEffect(() => {
    if (!isPending && !activeOrganization) {
      navigate({
        to: `${basePaths.settings}/${organizationViewPaths.settings.organizations}`,
        replace: true
      })
    }
  }, [
    basePaths.settings,
    isPending,
    navigate,
    organizationViewPaths.settings.organizations,
    activeOrganization
  ])

  const views = useMemo(
    () => [
      ...Object.entries(organizationViewPaths.organization).filter(
        ([name]) => rolesEnabled || name !== "roles"
      ),
      ...extensionTabs.map((tab) => [tab.id, tab.path] as const)
    ],
    [extensionTabs, organizationViewPaths.organization, rolesEnabled]
  )
  const currentView = view === "roles" && !rolesEnabled
    ? undefined
    : view ?? views.find(([, segment]) => segment === path)?.[0]

  if (!currentView) {
    const validPaths = Object.entries(organizationViewPaths.organization)
      .filter(([name]) => rolesEnabled || name !== "roles")
      .map(([, segment]) => segment)
      .join(", ")
    throw new Error(
      `[Better Auth UI] Unknown organization path "${path}". Valid paths are: ${validPaths}`
    )
  }

  if (!isPending && !activeOrganization) {
    return null
  }

  const selectedView =
    currentView === "roles" &&
    !canReadRoles.isPending &&
    !canReadRoles.data?.success
      ? "settings"
      : currentView

  return (
    <Tabs
      activation="manual"
      value={selectedView}
      onValueChange={(nextView) => {
        const segment = views.find(([name]) => name === nextView)?.[1]
        if (!segment) return

        const prefix = slug
          ? `${basePaths.organization}/${slugPrefix}${slug}`
          : basePaths.organization
        navigate({ to: `${prefix}/${segment}` })
      }}
      className={cn("w-full gap-4 md:gap-6", className)}
    >
      <div className={cn("@container", hideNav && "hidden")}>
        <TabsList
          aria-label={localization.settings.settings}
          className="@max-xs:[&_svg]:hidden"
        >
          <TabsTrigger value="settings" className="gap-1">
            <SettingsIcon className="text-muted-foreground" />

            {localization.settings.settings}
          </TabsTrigger>

          {teams && (
            <TabsTrigger value="teams" className="gap-1">
              <TeamsIcon className="text-muted-foreground" />
              {organizationLocalization.teams}
            </TabsTrigger>
          )}

          {rolesEnabled && (
            <TabsTrigger
              disabled={canReadRoles.isPending || !canReadRoles.data?.success}
              value="roles"
              className="gap-1"
            >
              <RolesIcon className="text-muted-foreground" />
              {organizationLocalization.roles}
            </TabsTrigger>
          )}

          {extensionTabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}

          <TabsTrigger value="people" className="gap-1">
            <UserIcon className="text-muted-foreground" />

            {organizationLocalization.people}
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="settings" tabIndex={-1}>
        {activeOrganization && (
          <OrganizationSettings
            organizationId={activeOrganization.id}
            organizationSlug={activeOrganization.slug}
          />
        )}
      </TabsContent>

      <TabsContent value="people" tabIndex={-1}>
        <OrganizationPeople />
      </TabsContent>

      {teams && (
        <TabsContent value="teams" tabIndex={-1}>
          <OrganizationTeams />
        </TabsContent>
      )}

      {rolesEnabled && (
        <TabsContent value="roles" tabIndex={-1}>
          {canReadRoles.data?.success ? (
            <OrganizationRoles organizationId={activeOrganization?.id ?? ""} />
          ) : null}
        </TabsContent>
      )}

      {extensionTabs.map((tab) => {
        const Extension = tab.component
        return (
          <TabsContent key={tab.id} value={tab.id} tabIndex={-1}>
            <Extension
              organizationId={activeOrganization?.id ?? ""}
              organizationSlug={activeOrganization?.slug ?? ""}
            />
          </TabsContent>
        )
      })}
    </Tabs>
  )
}
