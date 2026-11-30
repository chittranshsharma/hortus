import { pushIntentEvent, type SharedInputChannel } from '../../garden3d/InputIntents';

export interface BreathStatusSnapshot {
  phase: 'calibrating' | 'listening' | 'stopped' | 'error';
  breathLevel: number; // 0..1 normalized
  humLevel: number; // 0..1 normalized
  calProgress: number; // 0..1 during 1.5s room calibration
  errorMessage?: string;
}

const CALIBRATION_MS = 1500;

export class BreathWindController {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private rafId = 0;
  private destroyed = false;

  private readonly inputChannel: SharedInputChannel;
  private readonly onStatus: (status: BreathStatusSnapshot) => void;

  private startTs = 0;
  private noiseFloorSum = 0;
  private noiseFloorCount = 0;
  private noiseFloor = 0.04;
  private humFloorSum = 0;
  private humFloor = 0.05;

  private lastGustTs = 0;
  private lastUiEmitTs = 0;
  private gustSweepX = 0.5;
  private smoothBreath = 0;
  private smoothHum = 0;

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
        humLevel: 0,
        calProgress: 0,
        errorMessage: 'Microphone wind needs HTTPS or localhost.',
      });
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.onStatus({
        phase: 'error',
        breathLevel: 0,
        humLevel: 0,
        calProgress: 0,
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
      this.source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.65;
      this.source.connect(this.analyser);

      const bins = this.analyser.frequencyBinCount;
      this.freqData = new Uint8Array(new ArrayBuffer(bins));

      this.startTs = performance.now();
      this.noiseFloorSum = 0;
      this.noiseFloorCount = 0;
      this.humFloorSum = 0;
      this.smoothBreath = 0;
      this.smoothHum = 0;

      this.inputChannel.breathActive = true;
      this.inputChannel.breathCalibrating = true;
      this.inputChannel.breathLevel = 0;
      this.inputChannel.humLevel = 0;

      this.onStatus({
        phase: 'calibrating',
        breathLevel: 0,
        humLevel: 0,
        calProgress: 0,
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
        humLevel: 0,
        calProgress: 0,
        errorMessage: msg,
      });
      return false;
    }
  }

  private loop = (): void => {
    if (this.destroyed || !this.analyser || !this.freqData || !this.audioCtx) return;

    this.analyser.getByteFrequencyData(this.freqData);

    const sampleRate = this.audioCtx.sampleRate || 48000;
    const binHz = sampleRate / this.analyser.fftSize;
    const len = this.freqData.length;

    // 80..400 Hz tonal hum band vs 450..2600 Hz broadband breath band
    const humStart = Math.max(1, Math.floor(80 / binHz));
    const humEnd = Math.min(len - 1, Math.ceil(400 / binHz));
    const breathStart = Math.max(humEnd + 1, Math.floor(450 / binHz));
    const breathEnd = Math.min(len - 1, Math.ceil(2600 / binHz));

    let humMax = 0;
    let humSum = 0;
    const humBins = Math.max(1, humEnd - humStart + 1);
    for (let i = humStart; i <= humEnd; i++) {
      const v = this.freqData[i] / 255;
      humSum += v;
      if (v > humMax) humMax = v;
    }
    const humAvg = humSum / humBins;
    // Tonal score rewards clear harmonic peak well above band average
    const humTonality = Math.max(0, humMax - humAvg * 1.15);

    let breathSum = 0;
    let breathActiveBins = 0;
    const breathBins = Math.max(1, breathEnd - breathStart + 1);
    for (let i = breathStart; i <= breathEnd; i++) {
      const v = this.freqData[i] / 255;
      breathSum += v;
      if (v > 0.04) breathActiveBins++;
    }
    const breathAvg = breathSum / breathBins;
    const flatness = breathActiveBins / breathBins;
    const broadbandBreath = breathAvg * (0.45 + flatness * 0.55);

    const now = performance.now();
    const elapsed = now - this.startTs;

    if (elapsed < CALIBRATION_MS) {
      this.noiseFloorSum += broadbandBreath;
      this.humFloorSum += humTonality;
      this.noiseFloorCount += 1;

      if (now - this.lastUiEmitTs > 85) {
        this.lastUiEmitTs = now;
        this.onStatus({
          phase: 'calibrating',
          breathLevel: 0,
          humLevel: 0,
          calProgress: Math.min(1, elapsed / CALIBRATION_MS),
        });
      }
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    if (this.inputChannel.breathCalibrating) {
      this.inputChannel.breathCalibrating = false;
      const count = Math.max(1, this.noiseFloorCount);
      this.noiseFloor = Math.max(0.02, this.noiseFloorSum / count);
      this.humFloor = Math.max(0.025, this.humFloorSum / count);
    }

    const rawBreath = Math.max(0, (broadbandBreath - this.noiseFloor * 1.35) / 0.24);
    const rawHum = Math.max(0, (humTonality - this.humFloor * 1.35) / 0.28);

    this.smoothBreath += (Math.min(1, rawBreath) - this.smoothBreath) * 0.28;
    this.smoothHum += (Math.min(1, rawHum) - this.smoothHum) * 0.22;

    this.inputChannel.breathLevel = this.smoothBreath;
    this.inputChannel.humLevel = this.smoothHum;

    // Emit gentle gusts synced to audible exhalation without flooding the ring buffer
    if (this.smoothBreath > 0.14 && now - this.lastGustTs > 135) {
      this.lastGustTs = now;
      this.gustSweepX = 0.2 + ((Math.sin(now * 0.0017) * 0.5 + 0.5) * 0.6);
      const strength = 0.5 + this.smoothBreath * 1.85;
      pushIntentEvent(
        this.inputChannel,
        'gust',
        (this.gustSweepX - 0.5) * 8,
        0.5,
        0,
        this.gustSweepX,
        strength
      );
    }

    if (now - this.lastUiEmitTs > 90) {
      this.lastUiEmitTs = now;
      this.onStatus({
        phase: 'listening',
        breathLevel: this.smoothBreath,
        humLevel: this.smoothHum,
        calProgress: 1,
      });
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
    this.inputChannel.humLevel = 0;
  }
}
