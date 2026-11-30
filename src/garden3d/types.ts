import type * as THREE from 'three';
import type { TimePresetId } from '../config';

export interface QualityTier {
  label: 'low' | 'medium' | 'high' | 'ultra';
  dpr: number;
  grassScale: number; // 0.35..1.0 fraction of pre-allocated grass instances to draw
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  postProcessing: boolean;
  dof: boolean;
  bloom: boolean;
  antialias: boolean;
}

export interface PointerTelemetry {
  x: number;
  y: number;
  ndcX: number;
  ndcY: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  speed: number;
  inside: boolean;
  idleSeconds: number;
  lastMoveTs: number;
}

export interface InterpolatedLightState {
  /** Normalized daylight -> night factor (0=day, 1=night) */
  nightFactor: number;
  /** Firefly visibility (evening & night) */
  fireflyAlpha: number;
  /** Morning dew boost */
  morningDew: number;
  /** Cottage window warm glow */
  windowGlow: number;
  /** Active target preset */
  targetPreset: TimePresetId;
}

export interface DevStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  tier: string;
}

export type ToyMode = 'none' | 'ball' | 'feather';
