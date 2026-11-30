import type { TimePresetId } from '../config';

const STORAGE_KEY = 'hortus_state_v1';
const STORAGE_VERSION = 1;

export interface SavedPlantedLily {
  id: string;
  x: number;
  z: number;
  rotation: number;
  tiltX: number;
  scale: number;
  stemHeight: number;
  lean: number;
  hueTint: number; // 0=pure white, 1=warm cream, 2=soft blush pink, 3=chartreuse throat
  petalCount: 6 | 7;
  open: boolean;
}

export interface SavedLantern {
  id: string;
  x: number;
  z: number;
  lit: boolean;
}

export interface PersistedHortusState {
  version: number;
  preset: TimePresetId;
  plantedLilies: SavedPlantedLily[];
  lanterns: SavedLantern[];
}

const DEFAULT_STATE: PersistedHortusState = {
  version: STORAGE_VERSION,
  preset: 'afternoon',
  plantedLilies: [],
  lanterns: [],
};

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidPreset(v: unknown): v is TimePresetId {
  return v === 'morning' || v === 'afternoon' || v === 'evening' || v === 'night';
}

export function loadHortusState(): PersistedHortusState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE, plantedLilies: [], lanterns: [] };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_STATE, plantedLilies: [], lanterns: [] };
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== STORAGE_VERSION) {
      return { ...DEFAULT_STATE, plantedLilies: [], lanterns: [] };
    }

    const preset = isValidPreset(obj.preset) ? obj.preset : 'afternoon';

    const plantedLilies: SavedPlantedLily[] = [];
    if (Array.isArray(obj.plantedLilies)) {
      for (const item of obj.plantedLilies.slice(0, 16)) {
        if (typeof item !== 'object' || item === null) continue;
        const p = item as Record<string, unknown>;
        if (
          typeof p.id === 'string' &&
          isFiniteNum(p.x) &&
          isFiniteNum(p.z) &&
          isFiniteNum(p.rotation) &&
          isFiniteNum(p.tiltX) &&
          isFiniteNum(p.scale) &&
          isFiniteNum(p.stemHeight) &&
          isFiniteNum(p.lean)
        ) {
          plantedLilies.push({
            id: p.id,
            x: Math.max(-10, Math.min(10, p.x)),
            z: Math.max(-10, Math.min(10, p.z)),
            rotation: p.rotation,
            tiltX: p.tiltX,
            scale: Math.max(0.7, Math.min(1.25, p.scale)),
            stemHeight: Math.max(0.55, Math.min(1.35, p.stemHeight)),
            lean: Math.max(-0.2, Math.min(0.2, p.lean)),
            hueTint: isFiniteNum(p.hueTint) ? Math.floor(Math.max(0, Math.min(3, p.hueTint))) : 0,
            petalCount: p.petalCount === 7 ? 7 : 6,
            open: typeof p.open === 'boolean' ? p.open : true,
          });
        }
      }
    }

    const lanterns: SavedLantern[] = [];
    if (Array.isArray(obj.lanterns)) {
      for (const item of obj.lanterns.slice(0, 12)) {
        if (typeof item !== 'object' || item === null) continue;
        const l = item as Record<string, unknown>;
        if (typeof l.id === 'string' && isFiniteNum(l.x) && isFiniteNum(l.z)) {
          lanterns.push({
            id: l.id,
            x: Math.max(-9, Math.min(9, l.x)),
            z: Math.max(-9, Math.min(9, l.z)),
            lit: typeof l.lit === 'boolean' ? l.lit : true,
          });
        }
      }
    }

    return { version: STORAGE_VERSION, preset, plantedLilies, lanterns };
  } catch {
    return { ...DEFAULT_STATE, plantedLilies: [], lanterns: [] };
  }
}

export function saveHortusState(next: PersistedHortusState): void {
  try {
    const payload: PersistedHortusState = {
      version: STORAGE_VERSION,
      preset: next.preset,
      plantedLilies: next.plantedLilies,
      lanterns: next.lanterns,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode restrictions cleanly
  }
}
