// _visual-settle.mjs — the imagery wait that _chrome.mjs's generic settle
// deliberately does not do.
//
// settle() races each in-frame image's decode() against 2 s. That is right for
// a11y and perf probes (a probe should not hang on a slow asset). For pixel
// comparison it is the single biggest source of baseline lie: next/image
// optimises on demand, so the first request on a cold .next/cache — which is
// every CI run, every fresh build — can take several seconds. A capture that
// shoots before the fetch lands records a frame without imagery, and every
// later gate run compares against a baseline that shows less than the real
// page (or vice versa — the render flip-flops between runs).
//
// The rule here: an image that is in or near the viewport and has started
// loading MUST finish (load or error) before we shoot. Off-viewport lazy
// images are allowed to stay unloaded — that is what the lazy attribute is
// for, and waiting on them would pin the harness on content the screenshot
// cannot see.
const VIEWPORT_MARGIN = 200;
const IMAGE_TIMEOUT_MS = 12_000;

export async function settleForVisual(page) {
  await page
    .waitForFunction(
      (margin) =>
        Array.from(document.images ?? []).every((img) => {
          if (img.complete) return true;
          const rect = img.getBoundingClientRect();
          const inFrame = rect.bottom > -margin && rect.top < window.innerHeight + margin;
          return !inFrame;
        }),
      VIEWPORT_MARGIN,
      { timeout: IMAGE_TIMEOUT_MS },
    )
    .catch(() => {
      // Bounded on purpose, same philosophy as settle(): a frame that shows
      // what the page had drawn is still the truth. A hung gate helps nobody.
    });
  // complete means the fetch finished; decode() then covers the rasterise.
  await page
    .evaluate(async () => {
      const withTimeout = (promise, ms) =>
        Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
      const margin = 200;
      const inFrame = (img) => {
        const rect = img.getBoundingClientRect();
        return rect.bottom > -margin && rect.top < window.innerHeight + margin;
      };
      await Promise.allSettled(
        Array.from(document.images ?? [])
          .filter((img) => img.complete && img.naturalWidth > 0 && inFrame(img))
          .map((img) => withTimeout(img.decode?.() ?? Promise.resolve(), 3000)),
      );
    })
    .catch(() => {});
  // One beat for the final paint to composite the newly decoded frames.
  await page.waitForTimeout(150);
}
