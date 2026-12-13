import { BRAND } from '@stagepin/shared/brand';
import { AuthShell, AuthSwitch, GoogleButton, OrDivider, useProviders } from '@/components/auth-parts';
import { EmailLinkForm } from './SignIn';

/**
 * Account creation. There is no separate "register" call: the first verified sign-in
 * (Google or email link) creates the user and their workspace.
 */
export function SignUp() {
  const providers = useProviders();
  return (
    <AuthShell
      title={`Create your ${BRAND.name} account`}
      description="Collect pinned feedback from clients right on your staging site."
      footer={<AuthSwitch question="Already have an account?" label="Sign in" to="/sign-in" />}
    >
      {providers?.google && (
        <>
          <GoogleButton />
          <OrDivider />
        </>
      )}
      <EmailLinkForm
        inputId="signup-email"
        submitLabel="Sign up with email"
        sentText="We sent you a link to finish creating your account. It works once and expires in 15 minutes."
      />
    </AuthShell>
  );
}
