import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';

type Mail = { to: string[]; subject: string; text: string };

/** Sends one email with Resend. Throws when there is no key or Resend refuses it. */
async function viaResend(env: Env, mail: Mail): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not configured');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, ...mail }),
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
  await viaResend(env, mail);
}

/** Sends the magic link. In development without a key, logs it instead. */
export async function sendMagicLink(env: Env, email: string, link: string): Promise<void> {
  if (logOnly(env)) {
    console.log(`[mail] to=${email} link=${link}`);
    return;
  }
  await viaResend(env, {
    to: [email],
    subject: `Sign in to ${BRAND.name}`,
    text: `Sign in to ${BRAND.name}:\n\n${link}\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
  });
}
