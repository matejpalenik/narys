import type { Meta } from '@storybook/react-vite';
import {
  DeviceAuthorizationPreview,
  EmailOtpPreview,
  PhoneNumberPreview,
  SsoProviderSetupPreview,
  SsoDomainVerificationPreview,
  TwoFactorChallengePreview,
  TwoFactorSettingsPreview,
} from '../stories/plugins/AdvancedAuthentication.stories';
import { AdminPreview } from '../stories/plugins/AuthenticationHelpers.stories';
import {
  ApiKeysPreview,
  MagicLinkPreview,
  PasskeysPreview,
} from '../stories/plugins/CorePlugins.stories';
import {
  ActivityPreview,
  AgentApprovalPreview,
  AgentAuthorizationsPreview,
  AuthorizedApplicationsPreview,
  BillingPreview,
  OAuthClientsPreview,
  OAuthConsentPreview,
  OAuthSelectAccountPreview,
  OAuthSignUpPreview,
  WalletAccountsPreview,
} from '../stories/plugins/Integrations.stories';
import {
  AcceptInvitationPreview,
  OrganizationPeoplePreview,
  OrganizationRolesPreview,
  OrganizationSettingsPreview,
  OrganizationTeamsPreview,
  OrganizationsSettingsPreview,
} from '../stories/plugins/Organization.stories';

const meta = {
  title: 'Narys/Screens/Better Auth/Plugins',
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;

export const MagicLink = { render: MagicLinkPreview.render };
export const EmailOtp = { name: 'Email one-time code', render: EmailOtpPreview.render };
export const PhoneNumber = { render: PhoneNumberPreview.render };
export const DeviceAuthorization = { render: DeviceAuthorizationPreview.render };
export const TwoFactorSettings = { render: TwoFactorSettingsPreview.render };
export const TwoFactorChallenge = { render: TwoFactorChallengePreview.render };
export const SsoProviderSetup = {
  name: 'SSO provider setup',
  render: SsoProviderSetupPreview.render,
};
export const SsoDomainVerification = {
  name: 'SSO domain verification',
  render: SsoDomainVerificationPreview.render,
};
export const Administration = { render: AdminPreview.render };
export const ApiKeys = { name: 'API keys', render: ApiKeysPreview.render };
export const Passkeys = { render: PasskeysPreview.render };
export const Billing = { render: BillingPreview.render };
export const Activity = { render: ActivityPreview.render };
export const OAuthClients = { name: 'OAuth clients', render: OAuthClientsPreview.render };
export const OAuthConsent = { name: 'OAuth consent', render: OAuthConsentPreview.render };
export const OAuthAccountSelection = {
  name: 'OAuth account selection',
  beforeEach: OAuthSelectAccountPreview.beforeEach,
  render: OAuthSelectAccountPreview.render,
};
export const OAuthSignUp = {
  name: 'OAuth sign up',
  beforeEach: OAuthSignUpPreview.beforeEach,
  render: OAuthSignUpPreview.render,
};
export const AuthorizedApplications = { render: AuthorizedApplicationsPreview.render };
export const AgentApproval = {
  beforeEach: AgentApprovalPreview.beforeEach,
  render: AgentApprovalPreview.render,
};
export const AgentAuthorizations = { render: AgentAuthorizationsPreview.render };
export const WalletAccounts = { render: WalletAccountsPreview.render };
export const Organizations = { render: OrganizationsSettingsPreview.render };
export const OrganizationSettings = { render: OrganizationSettingsPreview.render };
export const OrganizationPeople = { render: OrganizationPeoplePreview.render };
export const OrganizationTeams = { render: OrganizationTeamsPreview.render };
export const OrganizationRoles = { render: OrganizationRolesPreview.render };
export const AcceptOrganizationInvitation = {
  beforeEach: AcceptInvitationPreview.beforeEach,
  render: AcceptInvitationPreview.render,
};
