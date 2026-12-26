/** Addresses typed or pasted together: commas, semicolons, spaces and new lines all part them. */
export const splitEmails = (text: string) => [...new Set(text.toLowerCase().split(/[\s,;]+/).filter(Boolean))];

/** Good enough to catch a typing mistake before anything is sent; the API decides. */
export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text);
