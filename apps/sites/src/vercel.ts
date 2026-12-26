import { dangerouslyDeleteByTag, getCache } from '@vercel/functions';
import { onNode } from './node';
import { serve, type Host } from './serve';

// The function on Vercel. build.mjs puts the settings of vercel.json in place of process.env.*.

const host: Host = {
  memory: {
    get: (key) => getCache().get(key),
    set: (key, value, ttl) => getCache().set(key, value, { ttl }),
  },
  // Not invalidateByTag(): it would show the old file once more to whoever comes first.
  forget: (tag) => dangerouslyDeleteByTag(tag),
};

export default onNode((request) => serve(request, { API_URL: process.env.STAGEPIN_API_URL!, API_REGION: process.env.STAGEPIN_API_REGION }, host));
