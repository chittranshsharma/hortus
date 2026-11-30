/**
 * Shared terrain height, garden soil bed mask, gravel path mask,
 * trimmed cat clearing mask, and planting validity helpers.
 */
export function getTerrainHeight(x: number, z: number): number {
  const h =
    Math.sin(x * 0.16 + 0.5) * Math.cos(z * 0.14 + 0.4) * 0.14 +
    Math.sin(x * 0.38 - 0.9) * Math.cos(z * 0.34 + 1.1) * 0.055 +
    Math.sin(x * 0.85 + 2.1) * Math.cos(z * 0.72 - 0.7) * 0.02;

  // Gently bank outer perimeter earth up behind surrounding hedges & walls so no flat horizon edge exists
  const outer = Math.max(0, Math.hypot(x / 6.8, (z + 1.8) / 6.4) - 0.92);
  const berm = Math.min(0.85, outer * outer * 0.95);

  const bed = getSoilBedWeight(x, z);
  return h + bed * 0.04 + berm;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 0..1 weight of dark loam soil flower beds around the lilies and borders */
export function getSoilBedWeight(x: number, z: number): number {
  const dHero = Math.hypot((x - 0.8) / 1.15, (z - 0.08) / 0.85);
  const dMid = Math.hypot((x + 0.25) / 0.85, (z + 1.25) / 0.75);
  const dSide = Math.hypot((x + 1.15) / 0.75, (z - 0.35) / 0.68);
  const dWall = smoothstep(-3.75, -4.65, z) * smoothstep(2.6, 1.6, x) * smoothstep(-4.4, -3.2, x);
  const b1 = 1 - smoothstep(0.55, 1.14, dHero);
  const b2 = 1 - smoothstep(0.55, 1.08, dMid);
  const b3 = 1 - smoothstep(0.52, 1.05, dSide);
  return Math.min(1, Math.max(b1, b2, b3 * 0.88, dWall * 0.72));
}

/** 0..1 weight of the winding cottage gravel path through the garden and wall archway */
export function getGravelPathWeight(x: number, z: number): number {
  // Main path winding from foreground-right past cottage door
  const centerX = 2.95 + Math.sin(z * 0.35) * 0.42 - z * 0.07;
  const distMain = Math.abs(x - centerX);
  const inMainZ = smoothstep(5.5, 3.6, z) * smoothstep(-6.2, -3.8, z);
  const wMain = (1 - smoothstep(0.45, 0.95, distMain)) * inMainZ;

  // Back-meadow footpath leading through the stone-wall arch (x ~ -1.85, z < -3.0)
  const archX = -1.85 + Math.sin(z * 0.28) * 0.32;
  const distArch = Math.abs(x - archX);
  const inArchZ = smoothstep(-1.4, -3.2, z) * smoothstep(-7.4, -5.4, z);
  const wArch = (1 - smoothstep(0.42, 0.88, distArch)) * inArchZ;

  return Math.min(1, Math.max(wMain, wArch));
}

/** 0..1 weight of the short-trimmed clover & patio clearing where the cat moves freely */
export function getCatClearingWeight(x: number, z: number): number {
  const dPatio = Math.hypot((x - 1.75) / 1.05, (z - 0.15) / 1.05);
  return 1 - smoothstep(0.55, 1.12, dPatio);
}

/** 0..1 weight of mossy shade under tree & along the stone wall */
export function getMossWeight(x: number, z: number): number {
  const underTree = 1 - smoothstep(0.8, 2.5, Math.hypot(x + 2.1, z + 2.7));
  const nearWall = 1 - smoothstep(0.15, 0.95, Math.abs(z + 4.85));
  return Math.min(1, Math.max(underTree * 0.85, nearWall * 0.7));
}

/** True when coordinates sit on fertile soil bed away from paths, structures, and benches */
export function isValidPlantSoilSpot(x: number, z: number): boolean {
  if (x < -4.2 || x > 3.2 || z < -4.65 || z > 2.4) return false;
  if (getGravelPathWeight(x, z) > 0.28) return false;
  // Clear of bench (-1.65, -0.45) and cottage footprint (x > 2.4, z < -3.6)
  if (x > 2.35 && z < -3.5) return false;
  if (x < -1.0 && x > -2.3 && z < 0.2 && z > -1.2) return false;
  // Wall line clearance
  if (Math.abs(z + 5.05) < 0.45) return false;
  return getSoilBedWeight(x, z) > 0.18;
}
