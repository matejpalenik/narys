import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { render } from 'react-email';
import { expect } from 'storybook/test';
import { useCatalogColorScheme } from '../../../.storybook/preview-theme';
import { ChangeEmailConfirmationEmail } from '../registry/components/auth/email/change-email-confirmation';
import { DeleteAccountVerificationEmail } from '../registry/components/auth/email/delete-account-verification';
import { EmailChangedEmail } from '../registry/components/auth/email/email-changed';
import { EmailVerificationEmail } from '../registry/components/auth/email/email-verification';
import { MagicLinkEmail } from '../registry/components/auth/email/magic-link';
import { NewDeviceEmail } from '../registry/components/auth/email/new-device';
import { OrganizationInvitationEmail } from '../registry/components/auth/email/organization-invitation';
import { OtpEmail } from '../registry/components/auth/email/otp-email';
import { PasswordChangedEmail } from '../registry/components/auth/email/password-changed';
import { ResetPasswordEmail } from '../registry/components/auth/email/reset-password';

type EmailPreviewArgs = { subject: string; template: ReactElement };

const recipient = 'ada@example.com';
const fixtureUrl = 'https://narys.example/auth';
const common = { appName: 'Narys', poweredBy: false };

function EmailPreview({ subject, markup }: Pick<EmailPreviewArgs, 'subject'> & { markup: string }) {
  const theme = useCatalogColorScheme();
  // The sandboxed srcdoc resolves prefers-color-scheme independently of the preview.
  const html = markup.replaceAll(
    '@media (prefers-color-scheme: dark)',
    theme === 'dark' ? '@media all' : '@media not all',
  );

  return (
    <main className="mx-auto min-h-dvh max-w-3xl p-4 sm:p-8">
      <iframe
        className="block min-h-[38rem] w-full rounded-lg border border-border"
        title={subject}
        sandbox=""
        srcDoc={html}
      />
    </main>
  );
}

const meta = {
  title: 'Narys/Screens/Better Auth/Email templates',
  tags: ['narys-catalog'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  loaders: [async ({ args }) => ({ markup: await render(args.template) })],
  render: ({ subject }, { loaded }) => (
    <EmailPreview subject={subject} markup={typeof loaded.markup === 'string' ? loaded.markup : ''} />
  ),
  play: async ({ args, canvas }) => {
    await expect(canvas.getByTitle(args.subject)).toHaveAttribute(
      'srcdoc',
      expect.stringContaining('Narys'),
    );
  },
} satisfies Meta<EmailPreviewArgs>;

export default meta;
type Story = StoryObj<EmailPreviewArgs>;

export const ChangeEmailConfirmation: Story = {
  args: {
    subject: 'Confirm your new email address',
    template: (
      <ChangeEmailConfirmationEmail
        {...common}
        newEmail="ada.new@example.com"
        url={`${fixtureUrl}/change-email`}
      />
    ),
  },
};

export const ChangeEmailConfirmationDark: Story = {
  args: ChangeEmailConfirmation.args,
  tags: ['!dev'],
  globals: { theme: 'dark' },
  play: async ({ args, canvas }) => {
    const email = canvas.getByTitle(args.subject);
    await expect(email).toHaveAttribute('sandbox', '');
    await expect(email).toHaveAttribute('srcdoc', expect.stringContaining('@media all'));
  },
};

export const DeleteAccountVerification: Story = {
  args: {
    subject: 'Confirm account deletion',
    template: (
      <DeleteAccountVerificationEmail
        {...common}
        email={recipient}
        url={`${fixtureUrl}/delete-account`}
      />
    ),
  },
};

export const EmailChanged: Story = {
  args: {
    subject: 'Your email address changed',
    template: <EmailChangedEmail {...common} oldEmail={recipient} newEmail="ada.new@example.com" />,
  },
};

export const EmailVerification: Story = {
  args: {
    subject: 'Verify your email address',
    template: (
      <EmailVerificationEmail {...common} email={recipient} url={`${fixtureUrl}/verify-email`} />
    ),
  },
};

export const MagicLink: Story = {
  args: {
    subject: 'Sign in to Narys',
    template: <MagicLinkEmail {...common} email={recipient} url={`${fixtureUrl}/magic-link`} />,
  },
};

export const NewDevice: Story = {
  args: {
    subject: 'New sign-in detected',
    template: (
      <NewDeviceEmail
        {...common}
        userEmail={recipient}
        deviceInfo={{
          browser: 'Chrome',
          os: 'macOS',
          location: 'Prague, Czechia',
          ipAddress: '192.0.2.10',
        }}
        secureAccountLink={`${fixtureUrl}/security`}
      />
    ),
  },
};

export const OrganizationInvitation: Story = {
  args: {
    subject: 'You’re invited to Design Engineering',
    template: (
      <OrganizationInvitationEmail
        {...common}
        email={recipient}
        inviterName="Grace Hopper"
        organizationName="Design Engineering"
        role="member"
        url={`${fixtureUrl}/accept-invitation`}
      />
    ),
  },
};

export const Otp: Story = {
  name: 'One-time code',
  args: {
    subject: 'Your verification code',
    template: <OtpEmail {...common} email={recipient} verificationCode="123456" />,
  },
};

export const PasswordChanged: Story = {
  args: {
    subject: 'Your password changed',
    template: <PasswordChangedEmail {...common} email={recipient} />,
  },
};

export const ResetPassword: Story = {
  args: {
    subject: 'Reset your Narys password',
    template: (
      <ResetPasswordEmail {...common} email={recipient} url={`${fixtureUrl}/reset-password`} />
    ),
  },
};
