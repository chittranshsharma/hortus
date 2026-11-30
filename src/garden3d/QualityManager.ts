import * as THREE from 'three';
import type { QualityTier } from './types';

function buildTier(label: QualityTier['label'], rawDpr: number): QualityTier {
  switch (label) {
    case 'low':
      return {
        label: 'low',
        dpr: 1,
        grassScale: 0.35,
        shadowMapSize: 512,
        shadowType: THREE.BasicShadowMap,
        postProcessing: false,
        dof: false,
        bloom: false,
        antialias: false,
        maxPlantedLilies: 5,
        maxLanterns: 3,
        maxLanternLights: 2,
      };
    case 'medium':
      return {
        label: 'medium',
        dpr: Math.min(rawDpr, 1.25),
        grassScale: 0.6,
        shadowMapSize: 1024,
        shadowType: THREE.PCFShadowMap,
        postProcessing: true,
        dof: false,
        bloom: true,
        antialias: false,
        maxPlantedLilies: 8,
        maxLanterns: 5,
        maxLanternLights: 2,
      };
    case 'high':
      return {
        label: 'high',
        dpr: Math.min(rawDpr, 1.75),
        grassScale: 0.82,
        shadowMapSize: 1024,
        shadowType: THREE.PCFShadowMap,
        postProcessing: true,
        dof: false,
        bloom: true,
        antialias: true,
        maxPlantedLilies: 12,
        maxLanterns: 8,
        maxLanternLights: 3,
      };
    case 'ultra':
      return {
        label: 'ultra',
        dpr: Math.min(rawDpr, 2),
        grassScale: 1.0,
        shadowMapSize: 1024,
        shadowType: THREE.PCFShadowMap,
        postProcessing: true,
        dof: true,
        bloom: true,
        antialias: true,
        maxPlantedLilies: 12,
        maxLanterns: 8,
        maxLanternLights: 3,
      };
  }
}

export function detectQualityTier(): QualityTier {
  const dpr = window.devicePixelRatio ?? 1;
  const cores = navigator.hardwareConcurrency ?? 4;
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

  if (isMobile && (cores <= 4 || dpr > 2.5)) return buildTier('low', dpr);
  if (isMobile) return buildTier('medium', dpr);
  if (cores >= 8) return buildTier('ultra', dpr);
  return buildTier('high', dpr);
}

const TIER_ORDER: QualityTier['label'][] = ['ultra', 'high', 'medium', 'low'];

/**
 * Hysteresis + cooldown quality adaptation:
 * - Downgrades only when rolling frame time > 48ms (<20fps) and cooldown expired.
 * - Upgrades slowly only when rolling frame time < 19ms (>52fps) so it never flip-flops.
 */
export class AdaptiveQualityController {
  private tier: QualityTier;
  private lastSwitchMs = 0;
  private readonly cooldownMs = 5000;

  constructor(initial: QualityTier) {
    this.tier = initial;
    this.lastSwitchMs = performance.now();
  }

  get current(): QualityTier {
    return this.tier;
  }

  evaluate(avgFrameMs: number, nowMs: number): QualityTier | null {
    if (nowMs - this.lastSwitchMs < this.cooldownMs) return null;

    const idx = TIER_ORDER.indexOf(this.tier.label);
    const rawDpr = window.devicePixelRatio ?? 1;

    if (avgFrameMs > 48 && idx < TIER_ORDER.length - 1) {
      this.tier = buildTier(TIER_ORDER[idx + 1], rawDpr);
      this.lastSwitchMs = nowMs;
      return this.tier;
    }

    // Hysteresis gap: require comfortably fast <19ms before stepping up
    if (avgFrameMs < 19 && idx > 0) {
      this.tier = buildTier(TIER_ORDER[idx - 1], rawDpr);
      this.lastSwitchMs = nowMs;
      return this.tier;
    }

    return null;
  }
}
