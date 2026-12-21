import { BRAND } from '@stagepin/shared/brand';

// HTML versions of the emails, in the dashboard's look: a white card on a light grey page,
// the logo, the brand blue. Tables and inline styles only, since that is what mail apps
// render reliably. The plain text goes along with every email.

const C = {
  page: '#f6f7f9',
  card: '#ffffff',
  border: '#e4e7ec',
  text: '#0f172a',
  muted: '#64748b',
  primary: '#1f5fe0',
  tint: '#eef4ff',
  tintBorder: '#d4e2fd',
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function button(label: string, url: string, primary: boolean): string {
  const style = primary
    ? `background:${C.primary};color:#ffffff;border:1px solid ${C.primary};`
    : `background:#ffffff;color:${C.text};border:1px solid ${C.border};`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px"><tr><td style="border-radius:10px;${style}">
<a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 22px;font:600 15px/1.2 ${FONT};text-decoration:none;border-radius:10px;${primary ? 'color:#ffffff' : `color:${C.text}`}">${escapeHtml(label)}</a>
</td></tr></table>`;
}

const paragraph = (html: string, muted = false) =>
  `<p style="margin:0 0 16px;font:400 15px/1.6 ${FONT};color:${muted ? C.muted : C.text}">${html}</p>`;

/** The frame around every email: logo, card, and a short line under it. */
export function layout(opts: { dashboardUrl: string; preheader: string; heading: string; body: string; footer: string; brand?: string | undefined }): string {
  const logo = `${opts.dashboardUrl.replace(/\/$/, '')}/apple-touch-icon.png`;
  // The logo is the product's, so mail in another brand's name goes without it.
  const mark = opts.brand
    ? ''
    : `<td style="vertical-align:middle;padding-right:10px"><img src="${escapeHtml(logo)}" width="32" height="32" alt="" style="display:block;border:0;border-radius:8px"></td>\n`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
${mark}<td style="vertical-align:middle;font:700 18px/1 ${FONT};color:${C.text};letter-spacing:-0.2px">${escapeHtml(opts.brand ?? BRAND.name)}</td>
</tr></table></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:16px;padding:32px">
<h1 style="margin:0 0 12px;font:700 22px/1.3 ${FONT};color:${C.text};letter-spacing:-0.3px">${escapeHtml(opts.heading)}</h1>
${opts.body}
</td></tr>
<tr><td style="padding:20px 4px 0;font:400 13px/1.5 ${FONT};color:${C.muted}">${escapeHtml(opts.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

/** The sign-in email: the code in a box, then the link as a button. */
export function signInHtml(opts: { dashboardUrl: string; code: string; link: string }): string {
  const digits = escapeHtml(opts.code);
  const body =
    paragraph('Enter this code on the sign-in screen:', true) +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr>
<td style="background:${C.tint};border:1px solid ${C.tintBorder};border-radius:12px;padding:14px 22px;font:700 32px/1 'SF Mono',Menlo,Consolas,monospace;letter-spacing:8px;color:${C.text}">${digits}</td>
</tr></table>` +
    paragraph('Or skip the code and use this button:', true) +
    button('Sign in', opts.link, true);
  return layout({
    dashboardUrl: opts.dashboardUrl,
    preheader: `Your sign-in code is ${opts.code}`,
    heading: `Sign in to ${BRAND.name}`,
    body,
    footer: 'The code and the button work once and expire in 15 minutes. If you did not ask for them, you can ignore this email.',
  });
}

const URL_LINE = /^https?:\/\/\S+$/;

/**
 * Turns one of the plain-text emails into HTML. A line that is only a URL becomes a
 * button, labelled with the line before it ("Join the project:"). The first button is
 * blue, the others outlined. Everything else becomes paragraphs.
 */
export function textToHtml(opts: { dashboardUrl: string; subject: string; text: string; brand?: string | undefined }): string {
  const blocks = opts.text.trim().split(/\n{2,}/);
  let buttons = 0;
  let footer = '';
  const parts: string[] = [];
  blocks.forEach((block, index) => {
    const lines = block.split('\n');
    const url = lines.at(-1)?.trim() ?? '';
    if (lines.length >= 2 && URL_LINE.test(url)) {
      const label = lines.slice(0, -1).join(' ').replace(/:\s*$/, '');
      parts.push(button(label, url, buttons++ === 0));
      return;
    }
    // A closing line on why the email came, or what to do if it was not expected, goes under the card.
    if (index === blocks.length - 1 && /ignore this email|^You get this email because/i.test(block)) {
      footer = block.replace(/\n/g, ' ');
      return;
    }
    parts.push(paragraph(lines.map(escapeHtml).join('<br>')));
  });
  return layout({
    dashboardUrl: opts.dashboardUrl,
    preheader: blocks[0]?.replace(/\n/g, ' ').slice(0, 140) ?? '',
    heading: opts.subject,
    body: parts.join('\n'),
    footer: footer || `You get this email from ${opts.brand ?? BRAND.name}.`,
    brand: opts.brand,
  });
}
