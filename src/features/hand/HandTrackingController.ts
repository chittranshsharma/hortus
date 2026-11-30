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

interface LandmarkerLike {
  detectForVideo(
    video: HTMLVideoElement,
    timestampMs: number
  ): { landmarks?: LandmarkPoint[][] };
  close(): void;
}

export class HandTrackingController {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private previewVideo: HTMLVideoElement | null = null;
  private landmarker: LandmarkerLike | null = null;
  private delegate: 'GPU' | 'CPU' = 'GPU';
  private rafId = 0;
  private destroyed = false;

  private readonly inputChannel: SharedInputChannel;
  private readonly onStatus: (s: HandStatusSnapshot) => void;

  private readonly filterX = new OneEuroFilter(1.7, 0.11);
  private readonly filterY = new OneEuroFilter(1.7, 0.11);

  private lastInferTs = 0;
  private lastVideoTime = -1;
  private lastEmitTs = 0;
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
      delegate: 'GPU',
      handDetected: false,
      gesture: 'none',
    });

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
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
      await vid.play();

      if (this.previewVideo) {
        this.previewVideo.srcObject = this.stream;
        void this.previewVideo.play().catch(() => {});
      }

      const mp = await import('@mediapipe/tasks-vision');
      if (this.destroyed) {
        this.stop();
        return false;
      }

      const vision = await mp.FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        this.landmarker = await mp.HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        });
        this.delegate = 'GPU';
      } catch {
        this.landmarker = await mp.HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        });
        this.delegate = 'CPU';
      }

      if (this.destroyed) {
        this.stop();
        return false;
      }

      this.onStatus({
        phase: 'tracking',
        delegate: this.delegate,
        handDetected: false,
        gesture: 'none',
      });

      this.loop();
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

  private loop = (): void => {
    if (this.destroyed || !this.video || !this.landmarker) return;

    const now = performance.now();
    // Cap inference at ~30fps so CPU/GPU thermal load stays gentle
    if (
      now - this.lastInferTs >= 33 &&
      this.video.readyState >= 2 &&
      this.video.currentTime !== this.lastVideoTime
    ) {
      this.lastInferTs = now;
      this.lastVideoTime = this.video.currentTime;

      let detected = false;
      let gesture: 'open' | 'pinch' | 'point' | 'none' = 'none';

      try {
        const res = this.landmarker.detectForVideo(this.video, now);
        const lms = res.landmarks?.[0];
        if (lms && lms.length >= 21) {
          detected = true;
          this.handLostFrames = 0;
          gesture = this.processLandmarks(lms, now);
        } else {
          this.handLostFrames++;
          if (this.handLostFrames > 8) {
            this.clearHandState();
          }
        }
      } catch {
        this.clearHandState();
      }

      if (now - this.lastEmitTs > 110) {
        this.lastEmitTs = now;
        this.onStatus({
          phase: 'tracking',
          delegate: this.delegate,
          handDetected: detected,
          gesture,
        });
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
    const rawMirrorX = 1 - indexTip.x;
    const rawY = indexTip.y;
    const nowSec = nowMs / 1000;
    const smoothX = this.filterX.filter(rawMirrorX, nowSec);
    const smoothY = this.filterY.filter(rawY, nowSec);

    const ndcX = Math.max(-0.96, Math.min(0.96, smoothX * 2 - 1));
    const ndcY = Math.max(-0.92, Math.min(0.92, -(smoothY * 2 - 1)));

    const dt = this.prevSampleTs > 0 ? Math.max(0.016, (nowMs - this.prevSampleTs) / 1000) : 0.033;
    const vx = (ndcX - this.prevNdcX) / dt;
    const vy = (ndcY - this.prevNdcY) / dt;
    const ndcSpeed = Math.hypot(vx, vy);
    this.prevNdcX = ndcX;
    this.prevNdcY = ndcY;
    this.prevSampleTs = nowMs;

    ch.handActive = true;
    ch.handNdcX = ndcX;
    ch.handNdcY = ndcY;
    ch.cursorSpeed = ndcSpeed * 120;

    // Pinch hysteresis
    const pinchDist = this.dist2d(thumbTip, indexTip);
    const pinching = this.wasPinching ? pinchDist < 0.072 : pinchDist < 0.048;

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

    // Edge-triggered pinch -> toggle nearest lily or nudge yarn ball
    if (pinching && !this.wasPinching) {
      ch.lilyToggleSeq += 1;
      ch.lilyToggleX = ch.handWorldX;
      ch.lilyToggleY = ch.handWorldY;
      ch.lilyToggleZ = ch.handWorldZ;
      pushIntentEvent(ch, 'toggle_lily_at', ch.handWorldX, ch.handWorldY, ch.handWorldZ);
      pushIntentEvent(ch, 'grab_toy', ch.handWorldX, ch.handWorldY, ch.handWorldZ);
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
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore WASM teardown error
      }
      this.landmarker = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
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
