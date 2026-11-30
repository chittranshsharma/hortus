import { pushIntentEvent, type SharedInputChannel } from '../../garden3d/InputIntents';

export interface BreathStatusSnapshot {
  phase: 'calibrating' | 'listening' | 'stopped' | 'error';
  breathLevel: number; // 0..1 normalized
  calProgress: number; // 0..1 during 1.4s room calibration
  activity: 'idle' | 'blowing';
  errorMessage?: string;
}

const CALIBRATION_MS = 1400;

export class BreathWindController {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private timeData: Float32Array<ArrayBuffer> | null = null;
  private rafId = 0;
  private destroyed = false;

  private readonly inputChannel: SharedInputChannel;
  private readonly onStatus: (status: BreathStatusSnapshot) => void;

  private startTs = 0;
  private lastSampleTs = 0;
  private noiseFloorSum = 0;
  private noiseFloorCount = 0;
  private noiseFloor = 0.035;

  private lastGustTs = 0;
  private lastUiEmitTs = 0;
  private smoothBreath = 0;
  private prevRms = 0;
  private impulseHoldUntil = 0;
  private driftPhase = 0;

  constructor(
    inputChannel: SharedInputChannel,
    onStatus: (status: BreathStatusSnapshot) => void
  ) {
    this.inputChannel = inputChannel;
    this.onStatus = onStatus;
  }

  async start(): Promise<boolean> {
    if (this.destroyed) return false;
    if (!window.isSecureContext) {
      this.onStatus({
        phase: 'error',
        breathLevel: 0,
        calProgress: 0,
        activity: 'idle',
        errorMessage: 'Microphone wind needs HTTPS or localhost.',
      });
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus({
        phase: 'error',
        breathLevel: 0,
        calProgress: 0,
        activity: 'idle',
        errorMessage: 'Microphone input is unavailable in this browser.',
      });
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      if (this.destroyed) {
        this.stop();
        return false;
      }

      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      // Input-only graph: NEVER connect analyser or source to audioCtx.destination
      if (this.destroyed) { this.stop(); return false; }
      this.source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.58;
      this.source.connect(this.analyser);

      const bins = this.analyser.frequencyBinCount;
      this.freqData = new Uint8Array(new ArrayBuffer(bins));
      this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));

      this.startTs = performance.now();
      this.noiseFloorSum = 0;
      this.noiseFloorCount = 0;
      this.smoothBreath = 0;
      this.prevRms = 0;
      this.impulseHoldUntil = 0;
      this.driftPhase = 0;

      this.inputChannel.breathActive = true;
      this.inputChannel.breathCalibrating = true;
      this.inputChannel.breathLevel = 0;

      this.onStatus({
        phase: 'calibrating',
        breathLevel: 0,
        calProgress: 0,
        activity: 'idle',
      });

      this.loop();
      return true;
    } catch (err) {
      this.stop();
      const name = err instanceof DOMException ? err.name : '';
      let msg = 'Could not access microphone.';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        msg = 'Microphone permission declined — allow access to blow wind with your breath.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        msg = 'No microphone device found on this device.';
      } else if (name === 'NotReadableError') {
        msg = 'Microphone is currently busy in another app.';
      }
      this.onStatus({
        phase: 'error',
        breathLevel: 0,
        calProgress: 0,
        activity: 'idle',
        errorMessage: msg,
      });
      return false;
    }
  }

  private loop = (): void => {
    if (this.destroyed || !this.analyser || !this.freqData || !this.timeData || !this.audioCtx) return;
    const now = performance.now();
    if (now - this.lastSampleTs < 33) {
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }
    this.lastSampleTs = now;
    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    let peak = 0;
    for (const sample of this.timeData) {
      sum += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    const rms = Math.sqrt(sum / this.timeData.length);
    const binHz = this.audioCtx.sampleRate / this.analyser.fftSize;
    let air = 0;
    let bins = 0;
    for (let i = Math.max(1, Math.floor(500 / binHz)); i < Math.min(this.freqData.length, Math.ceil(6500 / binHz)); i++) {
      air += this.freqData[i] / 255;
      bins++;
    }
    const energy = rms * 0.8 + air / Math.max(1, bins) * 0.65;
    const progress = Math.min(1, (now - this.startTs) / CALIBRATION_MS);
    if (progress < 1) {
      this.noiseFloorSum += energy;
      this.noiseFloorCount++;
      this.noiseFloor = Math.max(0.015, this.noiseFloorSum / this.noiseFloorCount);
    } else {
      this.inputChannel.breathCalibrating = false;
      // Reject brief sharp knocks while keeping sustained close-mic airflow.
      if (peak / Math.max(0.002, rms) > 6 && rms > this.prevRms * 3 + 0.04) this.impulseHoldUntil = now + 150;
      const level = now < this.impulseHoldUntil ? 0 : Math.min(1, Math.max(0, (energy - this.noiseFloor * 1.35 - 0.008) / 0.22));
      this.smoothBreath += (level - this.smoothBreath) * (level > this.smoothBreath ? 0.4 : 0.14);
      this.inputChannel.breathLevel = this.smoothBreath;
      if (energy < this.noiseFloor * 1.1) this.noiseFloor += (energy - this.noiseFloor) * 0.005;
      if (this.smoothBreath > 0.1 && now - this.lastGustTs > 160) {
        this.lastGustTs = now;
        this.driftPhase += 0.4;
        const x = 0.5 + Math.sin(this.driftPhase) * 0.3;
        pushIntentEvent(this.inputChannel, 'gust', (x - 0.5) * 8, 0.5, 0, x, 0.45 + this.smoothBreath * 2.1);
      }
    }
    this.prevRms = rms;
    if (now - this.lastUiEmitTs > 150) {
      this.lastUiEmitTs = now;
      this.onStatus({ phase: progress < 1 ? 'calibrating' : 'listening', breathLevel: this.smoothBreath, calProgress: progress, activity: this.smoothBreath > 0.1 ? 'blowing' : 'idle' });
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  stop(): void {
    this.destroyed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      this.source = null;
    }
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    }

    this.inputChannel.breathActive = false;
    this.inputChannel.breathCalibrating = false;
    this.inputChannel.breathLevel = 0;
  }
}
