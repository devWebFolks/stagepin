import type { Host } from '../src/serve';

/** What Vercel gives the server, in memory. `forgotten` lists the tags whose files the CDN was told to drop. */
export function memoryHost(): Host & { forgotten: string[] } {
  const kept = new Map<string, unknown>();
  const forgotten: string[] = [];
  return {
    forgotten,
    memory: {
      get: async (key) => kept.get(key) ?? null,
      set: async (key, value) => kept.set(key, value),
    },
    forget: async (tag) => forgotten.push(tag),
  };
}
