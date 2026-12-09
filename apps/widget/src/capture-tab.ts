// M3 spike, behind __SCREENSHOT_SPIKE__: one-click capture of the current tab with
// getDisplayMedia. No dependencies. The browser still shows its own share prompt.

type TabCaptureOptions = DisplayMediaStreamOptions & {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: 'include' | 'exclude';
};

export function canCaptureTab(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

/**
 * Captures one frame of the current tab as PNG. The widget host is hidden while the
 * frame is taken so the composer does not appear in the screenshot.
 */
export async function captureTab(host: HTMLElement): Promise<Blob> {
  const options: TabCaptureOptions = {
    video: { displaySurface: 'browser' } as MediaTrackConstraints,
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
  };
  const stream = await navigator.mediaDevices.getDisplayMedia(options);
  const previous = host.style.visibility;
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    host.style.visibility = 'hidden';
    await nextFrame();
    await new Promise((r) => setTimeout(r, 120)); // let the hidden state reach the capture
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/png'),
    );
  } finally {
    host.style.visibility = previous;
    for (const track of stream.getTracks()) track.stop();
  }
}
