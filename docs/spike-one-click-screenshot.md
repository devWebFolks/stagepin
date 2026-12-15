# Spike: one-click screenshot (M3)

**Status:** experiment behind the build flag `STAGEPIN_SCREENSHOT_SPIKE=1`. It is off by default, and esbuild drops the code from the production bundle when the flag is off.

## Approach tried

I tried tab capture with `navigator.mediaDevices.getDisplayMedia`. The code lives in `apps/widget/src/capture-tab.ts`.

1. The composer gets a **Capture tab** button.
2. The button requests the current tab with `preferCurrentTab: true`, `displaySurface: 'browser'` and `selfBrowserSurface: 'include'`.
3. The code hides the widget host, waits two animation frames plus 120 ms, and draws one video frame to a canvas.
4. It stops the stream and returns a PNG.
5. The PNG then goes through the same downscale and upload path as a pasted screenshot.

I did not build DOM rendering to canvas, the html2canvas style. That approach needs a library which, by itself, takes a large share of the 45 KB budget, so it would have to be lazy-loaded from a second file. It also redraws the page from CSS instead of photographing it, so web fonts, `backdrop-filter`, iframes and cross-origin images come out wrong.

## Results

I ran headless Chromium 1255 at 1280 × 800, with tab capture auto-accepted (`--auto-accept-this-tab-capture`). Each capture was compared pixel by pixel with Playwright's own `page.screenshot()`.

| Fixture | Size | Mean channel difference (0–255) | Pixels differing by more than 32 | Time | PNG size |
| --- | --- | --- | --- | --- | --- |
| `fixtures/plain` | 1280 × 800 | 0.83 | 0 % | 270 ms | 241 KB |
| `fixtures/webflow-cms` | 1280 × 800 | 0.06 | 0.05 % | 250 ms | 80 KB |

- **Fidelity:** the capture is pixel-faithful because it is the browser's real rendering, and the widget itself does not appear in the frame.
- **Bundle cost:** +0.3 KB gzip (19.0 KB without the flag, 19.3 KB with it). There are no dependencies.

## Limits

- **The browser always asks.** In Chrome the share dialog has the current tab preselected, but the user still clicks "Share", so it takes two clicks rather than one. A page cannot skip this prompt.
- **Some browsers can't do it.** Mobile browsers, iOS Safari in particular, do not offer `getDisplayMedia` at all. That is exactly where screenshots matter most for this product, because guests often comment from phones.
- **Desktop support is weaker outside Chrome.** As far as I know, Safari and Firefox support `getDisplayMedia` but not `preferCurrentTab`, so the user has to pick the tab or window from a list. I have not tested this in those browsers here; the button is shown only where the API exists.
- **Only the visible viewport is captured**, not the full page.
- **Chrome shows a "sharing this tab" bar** for a moment while the frame is taken.

## Recommendation

Do not ship this yet. Keep paste, drag-and-drop and the file picker as the main path.

Shipping tab capture later as an optional desktop-only **Capture tab** button would be cheap: 0.3 KB, no dependencies and faithful pixels. The cost is the browser's share prompt. It should only ship after a manual check in Safari and Firefox.

Do not pursue DOM-to-canvas: it would cost a large share of the bundle and the screenshots would be less accurate.

## Update, December 2026: what ships

The automatic screenshot draws the page itself, with no browser prompt (`review-capture.js`, loaded on demand).

- `capture-freeze.ts` copies the DOM and the page's own stylesheets into an SVG of the window's size, so the browser lays the copy out by the same rules. Animations, canvas and video frames are read at the moment the composer opens, not on Post.
- `capture-fallback.ts` (modern-screenshot, computed styles) is used only when the copy fails or a stylesheet that matters cannot be read.
- Not visible to a page, so missing from the image: cross-origin iframes, closed shadow roots, and images or videos whose host sends no CORS headers.
