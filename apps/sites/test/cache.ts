/** The Cache of Cloudflare's workers in memory: also answers a Range request from a whole file it holds. */
export function memoryCache(): Cache {
  const kept = new Map<string, { body: ArrayBuffer; headers: Headers }>();
  const keyOf = (request: RequestInfo | URL) => (request instanceof Request ? request.url : String(request));
  return {
    async match(request: RequestInfo | URL) {
      const hit = kept.get(keyOf(request));
      if (!hit) return undefined;
      const range = request instanceof Request ? /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('Range') ?? '') : null;
      return new Response(range ? hit.body.slice(Number(range[1]), Number(range[2]) + 1) : hit.body, { status: range ? 206 : 200, headers: hit.headers });
    },
    async put(request: RequestInfo | URL, response: Response) {
      kept.set(keyOf(request), { body: await response.arrayBuffer(), headers: response.headers });
    },
  } as unknown as Cache;
}
