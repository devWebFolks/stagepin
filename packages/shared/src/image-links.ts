// Pictures of comments and sites come straight from the storage, by links that work for a few
// minutes. No zod, so the widget can import this without the schema library.

/** How many pictures one request may ask for. */
export const MAX_IMAGE_LINKS = 60;

export type ImageLinksResponse = {
  /** A link for each path the caller may see. */
  links: Record<string, string>;
};

/** Pictures that come on screen together ask within this time of each other. */
const GATHER_MS = 30;

/**
 * Loads pictures through their links: what is asked for at about the same time goes in one
 * request to the API. Null means there is no working link, so the caller asks the API for the
 * picture itself.
 */
export function imageLoader(ask: (paths: string[]) => Promise<ImageLinksResponse>): (path: string) => Promise<Blob | null> {
  let waiting: { paths: Set<string>; links: Promise<Record<string, string>> } | null = null;

  const linkFor = async (path: string): Promise<string | undefined> => {
    if (!waiting || waiting.paths.size >= MAX_IMAGE_LINKS) {
      const paths = new Set<string>();
      const batch = {
        paths,
        links: new Promise((resolve) => setTimeout(resolve, GATHER_MS)).then(() => {
          if (waiting === batch) waiting = null;
          return ask([...paths]).then((answer) => answer.links);
        }),
      };
      waiting = batch;
    }
    waiting.paths.add(path);
    return (await waiting.links)[path];
  };

  return async (path) => {
    try {
      const link = await linkFor(path);
      const res = link ? await fetch(link) : null;
      return res?.ok ? await res.blob() : null;
    } catch {
      return null;
    }
  };
}
