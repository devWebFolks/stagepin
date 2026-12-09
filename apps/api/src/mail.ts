import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';

/** Sends the magic link with Resend. In development without a key, logs it instead. */
export async function sendMagicLink(env: Env, email: string, link: string): Promise<void> {
  if (!env.RESEND_API_KEY) {
    if (env.ENVIRONMENT === 'development') {
      console.log(`[mail] to=${email} link=${link}`);
      return;
    }
    throw new Error('RESEND_API_KEY is not configured');
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: `Sign in to ${BRAND.name}`,
      text: `Sign in to ${BRAND.name}:\n\n${link}\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
    }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}
