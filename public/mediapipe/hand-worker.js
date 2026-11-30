/* MediaPipe Tasks Vision is Apache-2.0 licensed. Runtime is self-hosted. */
self.exports = {};
let detector;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      importScripts('./vision-worker.js');
      const files = await self.exports.FilesetResolver.forVisionTasks(new URL('./wasm', self.location.href).href);
      const create = (delegate) => self.exports.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('./hand_landmarker.task', self.location.href).href, delegate },
        canvas: new OffscreenCanvas(192, 192),
        runningMode: 'VIDEO', numHands: 1,
      });
      let delegate = 'GPU';
      try { detector = await create('GPU'); }
      catch { delegate = 'CPU'; detector = await create('CPU'); }
      // Warm up shader compilation and inference before accepting live frames.
      const warmup = new Uint8ClampedArray(192 * 192 * 4);
      for (let i = 3; i < warmup.length; i += 4) warmup[i] = 255;
      detector.detectForVideo(new ImageData(warmup, 192, 192), 1);
      self.postMessage({ type: 'ready', delegate });
    } else if (data.type === 'frame') {
      {
        const start = performance.now();
        const result = detector.detectForVideo(new ImageData(new Uint8ClampedArray(data.pixels), data.width, data.height), data.timestamp);
        self.postMessage({ type: 'result', landmarks: result.landmarks[0] || [], timestamp: data.timestamp, duration: performance.now() - start });
      }
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
