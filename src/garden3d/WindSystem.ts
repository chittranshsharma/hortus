import * as THREE from 'three';

/**
 * Fixed-size ring-buffer spatial wind field + circular tap ripples.
 * Zero per-frame allocations; all uniforms mutated in place.
 */
export class WindSystem {
  readonly COLS = 128;
  private vel: Float32Array;
  private disp: Float32Array;
  private nextDisp: Float32Array;
  private clock = 0;

  // Fixed-size ring buffer of circular tap ripples (max 4 active, no array splice/alloc)
  private readonly MAX_RINGS = 4;
  private ringWriteIdx = 0;
  private ringX = new Float32Array(4);
  private ringZ = new Float32Array(4);
  private ringAge = new Float32Array(4);
  private ringStrength = new Float32Array(4);

  readonly uWindTime: THREE.IUniform<number> = { value: 0 };
  readonly uWindStrength: THREE.IUniform<number> = { value: 0 };
  readonly uWindDirection: THREE.IUniform<THREE.Vector2> = {
    value: new THREE.Vector2(1, 0),
  };
  readonly uWindField: THREE.IUniform<THREE.DataTexture>;
  readonly uWindRings: THREE.IUniform<THREE.Vector4[]> = {
    value: [
      new THREE.Vector4(0, 0, 99, 0),
      new THREE.Vector4(0, 0, 99, 0),
      new THREE.Vector4(0, 0, 99, 0),
      new THREE.Vector4(0, 0, 99, 0),
    ],
  };

  private fieldData: Float32Array;
  private fieldTex: THREE.DataTexture;

  constructor() {
    this.vel = new Float32Array(this.COLS);
    this.disp = new Float32Array(this.COLS);
    this.nextDisp = new Float32Array(this.COLS);
    this.fieldData = new Float32Array(this.COLS * 4);
    this.ringAge.fill(99);

    this.fieldTex = new THREE.DataTexture(
      this.fieldData,
      this.COLS,
      1,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    this.fieldTex.needsUpdate = true;
    this.uWindField = { value: this.fieldTex };
  }

  injectGust(normX: number, strength: number, radius = 0.12): void {
    const center = Math.min(1, Math.max(0, normX)) * (this.COLS - 1);
    const r = Math.max(2, radius * this.COLS);
    const s = Math.min(3, Math.max(-3, strength));
    const lo = Math.max(0, Math.floor(center - r));
    const hi = Math.min(this.COLS - 1, Math.ceil(center + r));
    for (let i = lo; i <= hi; i++) {
      const d = Math.abs(i - center) / r;
      const f = Math.cos(d * Math.PI * 0.5);
      this.vel[i] += s * f * f * 6;
    }
  }

  injectRing(worldX: number, worldZ: number, strength = 1.15): void {
    const idx = this.ringWriteIdx;
    this.ringX[idx] = worldX;
    this.ringZ[idx] = worldZ;
    this.ringAge[idx] = 0;
    this.ringStrength[idx] = strength;
    this.ringWriteIdx = (idx + 1) % this.MAX_RINGS;
  }

  update(dt: number, reducedMotion = false): void {
    const stepDt = reducedMotion ? dt * 0.22 : dt;
    this.clock += stepDt;
    const { COLS, vel, disp, nextDisp } = this;

    for (let i = 0; i < COLS; i++) {
      const left = i > 0 ? disp[i - 1] : disp[0] * 0.5;
      const right = i < COLS - 1 ? disp[i + 1] : disp[COLS - 1] * 0.5;
      const wave = (left + right - 2 * disp[i]) * 20;
      const drift = i > 0 ? (disp[i - 1] - disp[i]) * 8 : 0;
      const nx = i / (COLS - 1);
      const amp = reducedMotion ? 0.3 : 1.0;
      const ambient =
        (Math.sin(this.clock * 0.9 - nx * 5.1) * 0.18 +
          Math.sin(this.clock * 1.7 - nx * 9.3 + 1.1) * 0.09 +
          0.07) *
        amp;
      const spring = (ambient - disp[i]) * 8;
      const damp = -vel[i] * 3.2;
      nextDisp[i] = vel[i] + (spring + wave + drift + damp) * stepDt;
    }

    let totalAbs = 0;
    for (let i = 0; i < COLS; i++) {
      vel[i] = Math.min(6, Math.max(-6, nextDisp[i]));
      disp[i] = Math.min(2, Math.max(-2, disp[i] + vel[i] * stepDt));
      totalAbs += Math.abs(disp[i]);

      const off = i * 4;
      this.fieldData[off] = disp[i];
      this.fieldData[off + 1] = Math.abs(disp[i]);
      this.fieldData[off + 2] = this.clock;
      this.fieldData[off + 3] = 1;
    }
    this.fieldTex.needsUpdate = true;

    for (let i = 0; i < this.MAX_RINGS; i++) {
      if (this.ringAge[i] < 2.5) {
        this.ringAge[i] += stepDt;
        this.uWindRings.value[i].set(
          this.ringX[i],
          this.ringZ[i],
          this.ringAge[i],
          this.ringStrength[i]
        );
      } else {
        this.ringStrength[i] = 0;
        this.uWindRings.value[i].set(0, 0, 99, 0);
      }
    }

    const avg = totalAbs / COLS;
    this.uWindTime.value = this.clock;
    this.uWindStrength.value = Math.min(1, avg * 0.6);
    this.uWindDirection.value.set(1, 0);
  }

  sample(worldX: number, halfWidth = 20): number {
    const nx = (worldX / halfWidth) * 0.5 + 0.5;
    const scaled = Math.min(1, Math.max(0, nx)) * (this.COLS - 1);
    const i0 = Math.floor(scaled);
    const i1 = Math.min(this.COLS - 1, i0 + 1);
    return this.disp[i0] * (1 - (scaled - i0)) + this.disp[i1] * (scaled - i0);
  }

  dispose(): void {
    this.fieldTex.dispose();
  }
}
