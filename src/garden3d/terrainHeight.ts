/**
 * Shared terrain height, garden soil bed mask, and gravel path mask
 * so terrain splatting, grass density, soil props, plants, walls, and cat stay aligned.
 */
export function getTerrainHeight(x: number, z: number): number {
  const h =
    Math.sin(x * 0.18 + 0.5) * Math.cos(z * 0.15 + 0.4) * 0.16 +
    Math.sin(x * 0.42 - 0.9) * Math.cos(z * 0.36 + 1.1) * 0.065 +
    Math.sin(x * 0.9 + 2.1) * Math.cos(z * 0.78 - 0.7) * 0.025;

  // Keep soil beds slightly mounded for natural cottage bed relief
  const bed = getSoilBedWeight(x, z);
  return h + bed * 0.045;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 0..1 weight of dark loam soil flower beds around the two lily clusters and wall border */
export function getSoilBedWeight(x: number, z: number): number {
  const dHero = Math.hypot((x - 0.8) / 1.15, (z - 0.08) / 0.85);
  const dMid = Math.hypot((x + 0.25) / 0.8, (z + 1.25) / 0.7);
  const dWall = smoothstep(-3.8, -4.7, z) * smoothstep(3.0, 2.0, x);
  const b1 = 1 - smoothstep(0.55, 1.12, dHero);
  const b2 = 1 - smoothstep(0.55, 1.05, dMid);
  return Math.min(1, Math.max(b1, b2, dWall * 0.72));
}

/** 0..1 weight of the curved gravel path on the right side of the garden */
export function getGravelPathWeight(x: number, z: number): number {
  // Curved path flowing gently from front-right (x=2.7, z=2.8) toward cottage door (x=3.5, z=-3.6)
  const centerX = 2.95 + Math.sin(z * 0.35) * 0.45 - z * 0.08;
  const dist = Math.abs(x - centerX);
  const inZ = smoothstep(4.5, 3.2, z) * smoothstep(-5.2, -3.8, z);
  return (1 - smoothstep(0.45, 0.95, dist)) * inZ;
}

/** 0..1 weight of mossy shade under tree & along the stone wall */
export function getMossWeight(x: number, z: number): number {
  const underTree = 1 - smoothstep(0.8, 2.3, Math.hypot(x + 2.1, z + 2.7));
  const nearWall = 1 - smoothstep(0.15, 0.95, Math.abs(z + 4.85));
  return Math.min(1, Math.max(underTree * 0.85, nearWall * 0.7));
}
