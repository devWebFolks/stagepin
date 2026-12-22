/**
 * The address of an API call, pinned to the region the database is in. Supabase runs a
 * function near the caller, but every request makes several trips to the database, so next
 * to the database is faster. A query parameter, because a header would need CORS to allow it.
 * No region, or "auto", leaves the choice to Supabase.
 */
export function inRegion(url: string, region: string | undefined): string {
  return region && region !== 'auto' ? `${url}${url.includes('?') ? '&' : '?'}forceFunctionRegion=${region}` : url;
}
