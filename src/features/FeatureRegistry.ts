export type FeatureKey = 'breathWind' | 'handTracking' | 'webxrAr' | 'webgpuRenderer';

export interface FeatureFlagsState {
  breathSupported: boolean;
  handSupported: boolean;
  arSupported: boolean;
  webgpuSupported: boolean;
}

export const HAND_ASSETS_READY = true;

export async function probeFeatureCapabilities(): Promise<FeatureFlagsState> {
  const hasMedia =
    typeof navigator !== 'undefined' &&
    window.isSecureContext && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const hasAudioCtx =
    typeof window !== 'undefined' &&
    Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

  const breathSupported = hasMedia && hasAudioCtx;
  const handSupported = hasMedia && HAND_ASSETS_READY && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function';

  let arSupported = false;
  try {
    const xr = (navigator as Navigator & { xr?: { isSessionSupported: (m: string) => Promise<boolean> } }).xr;
    if (xr && typeof xr.isSessionSupported === 'function') {
      arSupported = await xr.isSessionSupported('immersive-ar');
    }
  } catch {
    arSupported = false;
  }

  let webgpuSupported = false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ requestDevice?: () => Promise<unknown> } | null> } }).gpu;
    if (gpu && typeof gpu.requestAdapter === 'function') {
      const adapter = await gpu.requestAdapter();
      webgpuSupported = adapter !== null;
    }
  } catch {
    webgpuSupported = false;
  }

  return { breathSupported, handSupported, arSupported, webgpuSupported };
}
