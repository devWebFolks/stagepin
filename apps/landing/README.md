# Landing page

The marketing page of bitmorepop, plain HTML, CSS and JavaScript without a build step.
Two versions live side by side until one is chosen.

- First: https://devwebfolks.github.io/stagepin/bitmorepop/ (this folder)
- Second: https://devwebfolks.github.io/stagepin/bitmorepop/v2/ (`v2/`)

`.github/workflows/pages.yml` copies the folder there on every push to main.

- Look at it locally: `npx serve apps/landing`
- Comments left on the page are a demo. They stay in the tab's memory and are never sent.
- When the page gets its own address, change `canonical` and the `og:` links in `index.html`.

## The second version

- It has `noindex` while it is a draft. When it is chosen, take that out and add `canonical` and `og:` links.
- `pop.js` holds the toaster's motion as functions of time; `main.js` plays them.
- The star from the logo (`.burst`) turns by an eighth when something pops: the toaster, the toaster on the phone,
  the copies in the AI section. Tone on tone (`--amber`) on yellow, small and yellow on black.
- `copy.mp4` (AI section) is a drawn, simplified scene. The page lights up the lines at the moments in `COPIED`.
- The videos show the real widget and dashboard on a demo shop, filmed frame by frame. `film.mp4` has a keyframe
  every 8 frames, because the scroll seeks in it. A new cut must keep that and start with the same picture:
  the hero lands exactly on the toaster of the first frame.
- `vendor/matter.min.js` is matter-js 0.20.0 (MIT), loaded only when the heap of comments comes into view.
