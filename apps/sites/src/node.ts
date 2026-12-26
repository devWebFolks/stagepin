import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';

/** Node's request and response around a handler that speaks in the web's ones. */
export const onNode = (handler: (request: Request) => Promise<Response>) => async (req: IncomingMessage, res: ServerResponse) => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, String(value));
  let request: Request;
  try {
    // A path that starts with // stays a path of this host.
    request = new Request(`https://${req.headers.host}/${(req.url ?? '/').replace(/^\//, '')}`, { method: req.method ?? 'GET', headers });
  } catch {
    res.writeHead(400).end();
    return;
  }
  const response = await handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  // People close pages and skip through videos: the rest of the file is then not read either.
  await pipeline(Readable.fromWeb(response.body as ReadableStream), res).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error);
  });
};
