import type * as THREE from 'three';
import type { TimePresetId } from '../config';

export type RendererBackend = 'webgl2' | 'webgpu';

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
  maxPlantedLilies: number;
  maxLanterns: number;
  maxLanternLights: number;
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
  nightFactor: number;
  fireflyAlpha: number;
  morningDew: number;
  windowGlow: number;
  targetPreset: TimePresetId;
}

export interface DevStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  tier: string;
  renderer: RendererBackend;
}

export type ToolMode = 'none' | 'plant' | 'lanterns' | 'ball' | 'feather';
export type ToyMode = 'none' | 'ball' | 'feather';
