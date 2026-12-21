import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';
import { signInHtml, textToHtml } from './mail-html';

type Mail = { to: string[]; subject: string; text: string; html?: string; brand?: string };

/**
 * Sends one email with Resend. `brand` replaces the product's name as the sender, for mail to
 * clients. Throws when there is no key or Resend refuses it.
 */
async function viaResend(env: Env, { brand, ...mail }: Mail): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not configured');
  const from = brand ? env.EMAIL_FROM.replace(/^[^<]*(?=<)/, `${brand} `) : env.EMAIL_FROM;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, ...mail }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}

const logOnly = (env: Env) => !env.RESEND_API_KEY && env.ENVIRONMENT === 'development';

/** Sends an email to the team or a client. In development without a key, logs it instead. */
export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (logOnly(env)) {
    console.log(`[mail] notice to=${mail.to.join(',')} subject=${mail.subject}`);
    return;
  }
  await viaResend(env, { ...mail, html: mail.html ?? textToHtml({ ...mail, dashboardUrl: env.DASHBOARD_URL }) });
}

/** Sends the magic link. In development without a key, logs it instead. */
export async function sendMagicLink(env: Env, email: string, link: string, code: string): Promise<void> {
  if (logOnly(env)) {
    console.log(`[mail] to=${email} link=${link} code=${code}`);
    return;
  }
  await viaResend(env, {
    to: [email],
    subject: `Your ${BRAND.name} code: ${code}`,
    text:
      `Your ${BRAND.name} sign-in code:\n\n${code}\n\n` +
      `Or open this link to sign in:\n${link}\n\n` +
      `The code and the link work once and expire in 15 minutes. If you did not ask for them, ignore this email.`,
    html: signInHtml({ dashboardUrl: env.DASHBOARD_URL, code, link }),
  });
}
