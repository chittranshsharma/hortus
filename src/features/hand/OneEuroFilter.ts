class LowPassFilter {
  private initialized = false;
  private prev = 0;

  filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.initialized = true;
      this.prev = value;
      return value;
    }
    const next = alpha * value + (1 - alpha) * this.prev;
    this.prev = next;
    return next;
  }

  last(): number {
    return this.prev;
  }

  reset(): void {
    this.initialized = false;
    this.prev = 0;
  }
}

export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTs = -1;

  constructor(minCutoff = 1.6, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  }

  filter(value: number, timestampSec: number): number {
    if (this.lastTs < 0) {
      this.lastTs = timestampSec;
      this.dxFilter.filter(0, 1);
      return this.xFilter.filter(value, 1);
    }
    const dt = Math.max(1 / 120, Math.min(0.2, timestampSec - this.lastTs));
    this.lastTs = timestampSec;

    const dx = (value - this.xFilter.last()) / dt;
    const edx = this.dxFilter.filter(dx, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }

  reset(): void {
    this.lastTs = -1;
    this.xFilter.reset();
    this.dxFilter.reset();
  }
}
