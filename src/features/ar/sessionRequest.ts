let pendingSession: Promise<XRSession> | null = null;

/** Called synchronously from the AR button to preserve browser user activation. */
export function requestGardenAr(overlayRoot: HTMLElement | null): Promise<XRSession> {
  if (!window.isSecureContext || !navigator.xr) return Promise.reject(new Error('AR needs HTTPS and a browser with immersive AR support.'));
  pendingSession = navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    optionalFeatures: ['light-estimation', ...(overlayRoot ? ['dom-overlay'] : [])],
    ...(overlayRoot ? { domOverlay: { root: overlayRoot } } : {}),
  });
  return pendingSession;
}

export function takeGardenArSession(): Promise<XRSession> {
  const request = pendingSession;
  pendingSession = null;
  return request ?? Promise.reject(new Error('Tap View on my table to start AR.'));
}
