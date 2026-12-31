// Why a page refuses to open in a frame on its own site, read from the headers it was sent with.

export type FrameBlock = { header: string; from: string; to: string };

/**
 * The header that keeps `host` from framing its own page, with the value it has and the one it needs.
 * Null when neither header explains it.
 */
export function frameBlock(headers: Headers, host: string): FrameBlock | null {
  // Several policies arrive as one value with commas; each of them has to allow the frame.
  const lists = (headers.get('content-security-policy') ?? '')
    .split(/\s*[,;]\s*/)
    .filter((directive) => /^frame-ancestors/i.test(directive));
  // Browsers ignore X-Frame-Options where a policy has frame-ancestors.
  if (lists.length) {
    const from = lists.find((list) => !list.split(/\s+|\/\//).some((s) => /^('self'|\*)$/i.test(s) || s === host));
    // The sites it allows already stay allowed; 'none' means nothing next to another source.
    return from ? { header: 'Content-Security-Policy', from, to: from.replace(/ 'none'/i, '').replace(/s\b/, "s 'self'") } : null;
  }
  return /deny/i.test(headers.get('x-frame-options') ?? '') ? { header: 'X-Frame-Options', from: 'DENY', to: 'SAMEORIGIN' } : null;
}
