export type GardenSound = 'purr' | 'meow';

// All sounds are synthesized locally. No microphone input reaches the speakers.
class GardenAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private birdTimer = 0;
  private lastPurr = -Infinity;
  private lastMeow = -Infinity;
  enabled = false;

  async toggle(): Promise<boolean> {
    if (!this.context) this.create();
    this.enabled = !this.enabled;
    if (this.enabled) {
      await this.context!.resume();
      this.master!.gain.setTargetAtTime(0.65, this.context!.currentTime, 0.15);
      this.scheduleBird();
    } else {
      this.master!.gain.setTargetAtTime(0, this.context!.currentTime, 0.08);
      clearTimeout(this.birdTimer);
      await this.context!.suspend();
    }
    return this.enabled;
  }

  visibility(hidden: boolean): void {
    if (!this.context || !this.enabled) return;
    clearTimeout(this.birdTimer);
    if (hidden) void this.context.suspend();
    else void this.context.resume().then(() => this.scheduleBird()).catch(() => {});
  }

  private create(): void {
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.master.connect(context.destination);
    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < samples.length; i++) {
      brown = (brown + (Math.random() * 2 - 1) * 0.025) / 1.025;
      samples[i] = brown * 4;
    }
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const gain = context.createGain();
    gain.gain.value = 0.065;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
  }

  play(sound: GardenSound): void {
    const context = this.context;
    if (!this.enabled || !context || context.state !== 'running') return;
    const now = context.currentTime;
    if (sound === 'purr') {
      if (now - this.lastPurr < 1.5) return;
      this.lastPurr = now;
      const source = context.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 280;
      const tremolo = context.createGain(); tremolo.gain.value = 0.45;
      const lfo = context.createOscillator(); lfo.frequency.value = 26;
      const modulation = context.createGain(); modulation.gain.value = 0.4;
      lfo.connect(modulation).connect(tremolo.gain);
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(0.7, now + 0.2);
      envelope.gain.setTargetAtTime(0, now + 1.8, 0.22);
      source.connect(filter).connect(tremolo).connect(envelope).connect(this.master!);
      source.start(now); lfo.start(now);
      source.stop(now + 3); lfo.stop(now + 3);
      source.onended = () => { source.disconnect(); filter.disconnect(); tremolo.disconnect(); envelope.disconnect(); lfo.disconnect(); modulation.disconnect(); };
      return;
    }
    if (now - this.lastMeow < 0.8) return;
    this.lastMeow = now;
    const voice = context.createOscillator(); voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(420, now);
    voice.frequency.exponentialRampToValueAtTime(760, now + 0.12);
    voice.frequency.exponentialRampToValueAtTime(390, now + 0.58);
    const formant = context.createBiquadFilter(); formant.type = 'bandpass';
    formant.frequency.setValueAtTime(1200, now);
    formant.frequency.exponentialRampToValueAtTime(650, now + 0.55);
    formant.Q.value = 2.5;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(0.09, now + 0.07);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    voice.connect(formant).connect(envelope).connect(this.master!);
    voice.start(now); voice.stop(now + 0.7);
    voice.onended = () => { voice.disconnect(); formant.disconnect(); envelope.disconnect(); };
  }

  private scheduleBird(): void {
    clearTimeout(this.birdTimer);
    if (!this.enabled || document.hidden) return;
    this.birdTimer = window.setTimeout(() => {
      const context = this.context!;
      if (context.state !== 'running') return;
      const now = context.currentTime;
      for (let i = 0; i < 3; i++) {
        const voice = context.createOscillator();
        const envelope = context.createGain();
        const start = now + i * 0.18;
        voice.frequency.setValueAtTime(2600 + Math.random() * 600, start);
        voice.frequency.exponentialRampToValueAtTime(1900, start + 0.1);
        envelope.gain.setValueAtTime(0, start);
        envelope.gain.linearRampToValueAtTime(0.012, start + 0.02);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
        voice.connect(envelope).connect(this.master!);
        voice.start(start); voice.stop(start + 0.13);
        voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
      }
      this.scheduleBird();
    }, 6000 + Math.random() * 8000);
  }
}

export const gardenAudio = new GardenAudio();
