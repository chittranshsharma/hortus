import { pushIntentEvent, type SharedInputChannel } from '../../garden3d/InputIntents';
import { OneEuroFilter } from './OneEuroFilter';

export interface HandStatusSnapshot {
  phase: 'starting' | 'tracking' | 'error';
  delegate: 'GPU' | 'CPU';
  handDetected: boolean;
  gesture: 'open' | 'pinch' | 'point' | 'none';
  errorMessage?: string;
}

interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export class HandTrackingController {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private previewVideo: HTMLVideoElement | null = null;
  private worker: Worker | null = null;
  private captureCanvas: HTMLCanvasElement | null = null;
  private captureContext: CanvasRenderingContext2D | null = null;
  private framePending = false;
  private inferenceInterval = 120;
  private startupTimer = 0;
  private frameTimer = 0;
  private delegate: 'GPU' | 'CPU' = 'CPU';
  private rafId = 0;
  private destroyed = false;

  private readonly inputChannel: SharedInputChannel;
  private readonly onStatus: (s: HandStatusSnapshot) => void;

  private readonly filterX = new OneEuroFilter(3.5, 0.35);
  private readonly filterY = new OneEuroFilter(3.5, 0.35);

  private lastInferTs = 0;
  private lastVideoTime = -1;
  private prevNdcX = 0;
  private prevNdcY = 0;
  private prevSampleTs = 0;
  private wasPinching = false;
  private lastGustTs = 0;
  private lastCallCatTs = 0;
  private handLostFrames = 0;

  constructor(
    inputChannel: SharedInputChannel,
    onStatus: (s: HandStatusSnapshot) => void
  ) {
    this.inputChannel = inputChannel;
    this.onStatus = onStatus;
  }

  attachPreviewElement(el: HTMLVideoElement | null): void {
    this.previewVideo = el;
    if (el && this.stream) {
      el.srcObject = this.stream;
      void el.play().catch(() => {});
    }
  }

  async start(): Promise<boolean> {
    if (this.destroyed) return false;
    if (!window.isSecureContext) {
      this.onStatus({
        phase: 'error',
        delegate: 'CPU',
        handDetected: false,
        gesture: 'none',
        errorMessage: 'Camera hand tracking requires HTTPS or localhost.',
      });
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus({
        phase: 'error',
        delegate: 'CPU',
        handDetected: false,
        gesture: 'none',
        errorMessage: 'Camera input is unavailable in this browser.',
      });
      return false;
    }

    this.onStatus({
      phase: 'starting',
      delegate: 'CPU',
      handDetected: false,
      gesture: 'none',
    });

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320, max: 640 },
          height: { ideal: 240, max: 480 },
          frameRate: { ideal: 15, max: 20 },
        },
        audio: false,
      });

      if (this.destroyed) {
        this.stop();
        return false;
      }

      const vid = document.createElement('video');
      vid.playsInline = true;
      vid.muted = true;
      vid.autoplay = true;
      vid.srcObject = this.stream;
      this.video = vid;
      Object.assign(vid.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
      vid.setAttribute('aria-hidden', 'true');
      document.body.appendChild(vid);
      await vid.play();
      if (this.destroyed) { this.stop(); return false; }

      if (this.previewVideo) {
        this.previewVideo.srcObject = this.stream;
        void this.previewVideo.play().catch(() => {});
      }

      this.captureCanvas = document.createElement('canvas');
      this.captureContext = this.captureCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!this.captureContext) throw new Error('Camera capture is unavailable.');
      this.worker = new Worker('/mediapipe/hand-worker.js');
      this.startupTimer = window.setTimeout(() => this.fail('Hand tracking took too long to start. Try Reach in again.'), 30000);
      this.worker.onerror = () => this.fail('Hand tracking could not load. Try reloading the page.');
      this.worker.onmessage = ({ data }) => {
        if (this.destroyed) return;
        if (data.type === 'error') {
          this.fail('Hand tracking stopped. Try Reach in again.');
        } else if (data.type === 'ready') {
          clearTimeout(this.startupTimer);
          this.delegate = data.delegate === 'GPU' ? 'GPU' : 'CPU';
          this.onStatus({ phase: 'tracking', delegate: this.delegate, handDetected: false, gesture: 'none' });
          this.loop();
        } else if (data.type === 'result') {
          clearTimeout(this.frameTimer);
          this.framePending = false;
          const landmarks = data.landmarks as LandmarkPoint[];
          const detected = landmarks.length >= 21;
          this.inferenceInterval = detected ? Math.max(45, Math.min(140, data.duration * 1.5)) : 180;
          let gesture: HandStatusSnapshot['gesture'] = 'none';
          if (detected) {
            this.handLostFrames = 0;
            gesture = this.processLandmarks(landmarks, data.timestamp);
          } else if (++this.handLostFrames > 3) {
            this.clearHandState();
          }
          this.onStatus({ phase: 'tracking', delegate: this.delegate, handDetected: detected, gesture });
        }
      };
      this.worker.postMessage({ type: 'init' });
      return true;
    } catch (err) {
      this.stop();
      const name = err instanceof DOMException ? err.name : '';
      let msg = 'Could not start camera hand tracking.';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        msg = 'Camera permission declined — allow access to reach into the garden.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        msg = 'No camera found on this device.';
      } else if (name === 'NotReadableError') {
        msg = 'Camera is currently busy in another app.';
      }
      this.onStatus({
        phase: 'error',
        delegate: this.delegate,
        handDetected: false,
        gesture: 'none',
        errorMessage: msg,
      });
      return false;
    }
  }

  private fail(message: string): void {
    if (this.destroyed) return;
    this.stop();
    this.onStatus({ phase: 'error', delegate: 'CPU', handDetected: false, gesture: 'none', errorMessage: message });
  }

  private loop = (): void => {
    if (this.destroyed || !this.video || !this.worker) return;
    const now = performance.now();
    // Transfer one small frame at a time. Inference never blocks garden rendering.
    if (!this.framePending && now - this.lastInferTs >= this.inferenceInterval && this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
      this.lastInferTs = now;
      this.lastVideoTime = this.video.currentTime;
      this.framePending = true;
      const width = 192;
      const height = Math.max(1, Math.round(width * this.video.videoHeight / this.video.videoWidth));
      const canvas = this.captureCanvas!;
      const context = this.captureContext!;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      try {
        context.drawImage(this.video, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        this.frameTimer = window.setTimeout(() => this.fail('Hand tracking stopped responding. Try Reach in again.'), 8000);
        this.worker.postMessage({ type: 'frame', pixels: pixels.data.buffer, width, height, timestamp: now }, [pixels.data.buffer]);
      } catch {
        this.fail('Camera frames are unavailable. Try Reach in again.');
        return;
      }
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private dist2d(a: LandmarkPoint, b: LandmarkPoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private processLandmarks(
    lms: LandmarkPoint[],
    nowMs: number
  ): 'open' | 'pinch' | 'point' | 'none' {
    const ch = this.inputChannel;
    const wrist = lms[0];
    const thumbTip = lms[4];
    const indexPip = lms[6];
    const indexTip = lms[8];
    const middlePip = lms[10];
    const middleTip = lms[12];
    const ringPip = lms[14];
    const ringTip = lms[16];

    // Horizontally mirror front-facing camera coordinates -> natural NDC [-1..1]
    if (!Number.isFinite(indexTip.x) || !Number.isFinite(indexTip.y)) {
      return 'none';
    }
    const rawMirrorX = 1 - indexTip.x;
    const rawY = indexTip.y;
    const nowSec = nowMs / 1000;
    const smoothX = this.filterX.filter(rawMirrorX, nowSec);
    const smoothY = this.filterY.filter(rawY, nowSec);
    if (!Number.isFinite(smoothX) || !Number.isFinite(smoothY)) {
      this.clearHandState();
      return 'none';
    }

    const ndcX = Math.max(-0.96, Math.min(0.96, smoothX * 2 - 1));
    const ndcY = Math.max(-0.92, Math.min(0.92, -(smoothY * 2 - 1)));

    const firstSample = this.prevSampleTs === 0;
    const dt = this.prevSampleTs > 0 ? Math.max(0.016, (nowMs - this.prevSampleTs) / 1000) : 0.033;
    const vx = firstSample ? 0 : (ndcX - this.prevNdcX) / dt;
    const vy = firstSample ? 0 : (ndcY - this.prevNdcY) / dt;
    const ndcSpeed = Math.hypot(vx, vy);
    this.prevNdcX = ndcX;
    this.prevNdcY = ndcY;
    this.prevSampleTs = nowMs;

    ch.handActive = true;
    ch.handSampleTs = nowMs;
    ch.handVelocityX = Math.max(-4, Math.min(4, vx));
    ch.handVelocityY = Math.max(-4, Math.min(4, vy));
    ch.handNdcX = ndcX;
    ch.handNdcY = ndcY;
    ch.cursorSpeed = ndcSpeed * 120;

    // Pinch hysteresis. Mobile selfie cameras rarely resolve fingertip contact
    // tightly enough for the old 0.34 threshold, especially at arm's length.
    // The wider engage/release gap keeps activation easy without flickering.
    const palmSize = Math.max(0.03, this.dist2d(lms[5], lms[17]));
    const pinchRatio = this.dist2d(thumbTip, indexTip) / palmSize;
    const pinching = this.wasPinching ? pinchRatio < 0.78 : pinchRatio < 0.58;

    const indexExtended = this.dist2d(wrist, indexTip) > this.dist2d(wrist, indexPip) * 1.12;
    const middleCurled = this.dist2d(wrist, middleTip) < this.dist2d(wrist, middlePip) * 1.15;
    const ringCurled = this.dist2d(wrist, ringTip) < this.dist2d(wrist, ringPip) * 1.15;
    const isPoint = indexExtended && middleCurled && ringCurled && !pinching;

    let gesture: 'open' | 'pinch' | 'point' | 'none' = 'open';
    if (pinching) gesture = 'pinch';
    else if (isPoint) gesture = 'point';

    ch.handPinching = pinching;
    ch.handGesture = gesture;
    ch.handIndexSteady = !pinching && ndcSpeed < 0.42;

    // Edge-triggered pinch. HandRing resolves the exact object beneath the
    // fingertip ray; this never snaps to a nearby lily.
    if (pinching && !this.wasPinching) {
      ch.handPinchPending = true;
    }
    this.wasPinching = pinching;

    // Horizontal hand sweep triggers grass wind gust
    if (Math.abs(vx) > 1.45 && nowMs - this.lastGustTs > 190) {
      this.lastGustTs = nowMs;
      const strength = Math.max(-2.4, Math.min(2.4, vx * 0.95));
      pushIntentEvent(
        ch,
        'gust',
        ch.handWorldX,
        ch.handWorldY,
        ch.handWorldZ,
        Math.max(0.05, Math.min(0.95, (ndcX + 1) * 0.5)),
        strength
      );
    }

    // Pointing downward near lower half of garden calls the cat gently
    if (isPoint && ndcY < -0.25 && ndcSpeed < 0.35 && nowMs - this.lastCallCatTs > 2800) {
      this.lastCallCatTs = nowMs;
      pushIntentEvent(ch, 'call_cat', ch.handWorldX, ch.handWorldY, ch.handWorldZ);
    }

    return gesture;
  }

  private clearHandState(): void {
    const ch = this.inputChannel;
    ch.handActive = false;
    ch.handPinching = false;
    ch.handIndexSteady = false;
    ch.handGesture = 'none';
    ch.handPinchPending = false;
    ch.handVelocityX = 0;
    ch.handVelocityY = 0;
    ch.cursorActive = false;
    this.prevSampleTs = 0;
    this.wasPinching = false;
    this.filterX.reset();
    this.filterY.reset();
  }

  stop(): void {
    this.destroyed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.clearHandState();
    clearTimeout(this.startupTimer);
    clearTimeout(this.frameTimer);
    this.worker?.terminate();
    this.worker = null;
    this.captureCanvas = null;
    this.captureContext = null;
    this.framePending = false;
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    if (this.previewVideo) {
      this.previewVideo.srcObject = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop error
        }
      }
      this.stream = null;
    }
  }
}
