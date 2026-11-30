import type { SavedLantern, SavedPlantedLily } from '../utils/storage';
import { getTerrainHeight, isValidPlantSoilSpot } from './terrainHeight';

export interface LilyPlacement {
  id: number;
  x: number;
  z: number;
  rotation: number;
  tiltX: number;
  scale: number;
  stemHeight: number;
  initialBloom: number; // 0.06=tight bud, 0.18=swollen, 0.36=cracking, 0.85..1=open
  lean: number;
}

export const LILY_PLACEMENTS: LilyPlacement[] = [
  // Hero foreground-right cluster (varied facing, height, openness, age)
  { id: 0, x: 0.72, z: 0.14, rotation: -0.42, tiltX: 0.62, scale: 1.06, stemHeight: 1.12, initialBloom: 1.0, lean: -0.06 },
  { id: 1, x: 0.42, z: 0.48, rotation: -0.68, tiltX: 0.5, scale: 0.94, stemHeight: 0.84, initialBloom: 0.06, lean: 0.08 },
  { id: 2, x: 1.04, z: -0.16, rotation: -0.26, tiltX: 0.66, scale: 1.0, stemHeight: 1.24, initialBloom: 0.92, lean: -0.04 },
  { id: 3, x: 1.18, z: 0.42, rotation: -0.88, tiltX: 0.56, scale: 0.92, stemHeight: 0.76, initialBloom: 0.36, lean: 0.12 },
  { id: 4, x: 0.54, z: -0.25, rotation: -0.15, tiltX: 0.48, scale: 0.88, stemHeight: 0.96, initialBloom: 0.18, lean: -0.1 },
  // Midground companion cluster
  { id: 5, x: -0.44, z: -1.12, rotation: -0.12, tiltX: 0.68, scale: 0.92, stemHeight: 0.9, initialBloom: 0.96, lean: 0.05 },
  { id: 6, x: -0.12, z: -1.42, rotation: 0.28, tiltX: 0.52, scale: 0.85, stemHeight: 1.04, initialBloom: 0.08, lean: -0.07 },
  { id: 7, x: 1.68, z: -0.98, rotation: -0.62, tiltX: 0.64, scale: 0.94, stemHeight: 0.95, initialBloom: 0.84, lean: 0.06 },
];

export const MAX_PLANTED_POOL = 12;

export function getHeroLilyY(spec: LilyPlacement): number {
  const groundY = getTerrainHeight(spec.x, spec.z) - 0.02;
  return groundY + spec.stemHeight * spec.scale;
}

export function createPlantedSeed(x: number, z: number): SavedPlantedLily {
  return {
    id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    x,
    z,
    rotation: Math.random() * Math.PI * 2,
    tiltX: 0.45 + Math.random() * 0.22,
    scale: 0.82 + Math.random() * 0.28,
    stemHeight: 0.72 + Math.random() * 0.42,
    lean: (Math.random() - 0.5) * 0.18,
    hueTint: Math.floor(Math.random() * 4),
    petalCount: Math.random() < 0.22 ? 7 : 6,
    open: true,
  };
}

export function isSpotTooClose(
  x: number,
  z: number,
  heroCoords: Array<{ x: number; z: number }>,
  planted: SavedPlantedLily[]
): boolean {
  for (let i = 0; i < heroCoords.length; i++) {
    if (Math.hypot(x - heroCoords[i].x, z - heroCoords[i].z) < 0.32) return true;
  }
  for (let i = 0; i < planted.length; i++) {
    if (Math.hypot(x - planted[i].x, z - planted[i].z) < 0.3) return true;
  }
  return false;
}

export function canPlantAtSpot(
  x: number,
  z: number,
  heroCoords: Array<{ x: number; z: number }>,
  planted: SavedPlantedLily[]
): boolean {
  return isValidPlantSoilSpot(x, z) && !isSpotTooClose(x, z, heroCoords, planted);
}

export const MAX_LANTERN_POOL = 8;

export function createLanternSeed(x: number, z: number): SavedLantern {
  return {
    id: `ln-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    x,
    z,
    lit: true,
  };
}

export function canPlaceLanternAt(
  x: number,
  z: number,
  existing: SavedLantern[]
): boolean {
  if (x < -7.5 || x > 7.5 || z < -8.5 || z > 5.5) return false;
  if (x > 2.4 && z < -3.6) return false; // Cottage body
  if (Math.abs(z + 5.08) < 0.45 && Math.abs(x + 1.85) > 0.7) return false; // Stone wall
  for (let i = 0; i < existing.length; i++) {
    if (Math.hypot(x - existing[i].x, z - existing[i].z) < 0.42) return false;
  }
  return true;
}
