import { BRAND, CLIENT_BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';
import { signInHtml, textToHtml } from './mail-html';

type Mail = { to: string[]; subject: string; text: string; html?: string; brand?: string; replyTo?: string };

/**
 * Sends one email with Resend. `brand` replaces the product's name as the sender, for mail to
 * clients. Throws when there is no key or Resend refuses it.
 */
async function viaResend(env: Env, { brand, replyTo, ...mail }: Mail): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not configured');
  // EMAIL_FROM gives the address; the name in front of it is always the brand's.
  const from = env.EMAIL_FROM.replace(/^[^<]*(?=<)/, `${brand ?? BRAND.name} `);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, ...mail, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}

const logOnly = (env: Env) => !env.RESEND_API_KEY && env.ENVIRONMENT === 'development';

/** Sends an email to the team or a client. In development without a key, logs it instead. */
export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (logOnly(env)) {
    console.log(`[mail] notice to=${mail.to.join(',')} subject=${mail.subject} links=${mail.text.match(/https?:\/\/\S+/g)?.join(' ') ?? ''}`);
    return;
  }
  await viaResend(env, { ...mail, html: mail.html ?? textToHtml({ ...mail, dashboardUrl: env.DASHBOARD_URL }) });
}

/** Sends a guest the code that shows the email is theirs. In development without a key, logs it instead. */
export async function sendGuestCode(env: Env, email: string, code: string): Promise<void> {
  if (logOnly(env)) {
    console.log(`[mail] guest to=${email} code=${code}`);
    return;
  }
  // A guest knows the agency, not the product.
  await sendMail(env, {
    to: [email],
    brand: CLIENT_BRAND.name,
    subject: `Your ${CLIENT_BRAND.name} code: ${code}`,
    text:
      `Enter this code on the site to go on commenting as ${email}:\n\n${code}\n\n` +
      `The code works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
  });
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
