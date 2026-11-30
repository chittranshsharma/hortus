import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gardenAudio } from '../features/audio/GardenAudio';
import { useFrame, useThree } from '@react-three/fiber';
import { getTerrainHeight } from './terrainHeight';
import { getLoadedTslLibrary, isWebGpuRenderer } from './renderer/RendererFactory';
import type { WindSystem } from './WindSystem';
import type { InterpolatedLightState, PointerTelemetry } from './types';
import type { ToyState } from './CatToys';
import type { KnockedPropsSharedState } from './KnockableProps';
import type { SharedInputChannel } from './InputIntents';
import type { LitLanternTarget } from './Lanterns';

interface CatProps {
  wind: WindSystem;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  knockedPropsRef?: React.MutableRefObject<KnockedPropsSharedState>;
  litLanternsRef?: React.MutableRefObject<LitLanternTarget[]>;
  butterflyPosRef: React.MutableRefObject<THREE.Vector3>;
  beePosRef: React.MutableRefObject<THREE.Vector3>;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  toyStateRef: React.MutableRefObject<ToyState>;
  paused: boolean;
  onDiscover?: (label: string) => void;
}

type CatState =
  | 'sit'
  | 'walk'
  | 'trot'
  | 'groom'
  | 'stretch'
  | 'nap'
  | 'sniff'
  | 'watch'
  | 'stalk'
  | 'pounce'
  | 'startled';

function makeFurTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const ctx = albedoCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#c27136');
  grad.addColorStop(0.55, '#d6894a');
  grad.addColorStop(1, '#e8ae72');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft tabby mackerel stripes
  ctx.fillStyle = 'rgba(118, 56, 20, 0.42)';
  for (let i = 0; i < 9; i++) {
    const x = 18 + i * 26;
    ctx.beginPath();
    ctx.ellipse(x, h * 0.42, 7, 68, (i % 2 === 0 ? 1 : -1) * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine fur hair strokes
  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const warm = rand();
    ctx.strokeStyle =
      warm > 0.65
        ? 'rgba(246, 208, 162, 0.28)'
        : warm < 0.25
          ? 'rgba(110, 52, 18, 0.26)'
          : 'rgba(216, 140, 74, 0.24)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 4, y + 4 + rand() * 5);
    ctx.stroke();
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = w;
  normalCanvas.height = h;
  const nCtx = normalCanvas.getContext('2d')!;
  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const nx = Math.floor(110 + rand() * 36);
    const ny = Math.floor(112 + rand() * 36);
    nCtx.strokeStyle = `rgb(${nx},${ny},245)`;
    nCtx.lineWidth = 1.2;
    nCtx.beginPath();
    nCtx.moveTo(x, y);
    nCtx.lineTo(x, y + 6);
    nCtx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;

  return { map, normalMap };
}

function buildSculptedTorsoGeo(): THREE.BufferGeometry {
  // Organic lathe profile along Y then rotated to lie along Z axis (tail -> chest)
  const pts: THREE.Vector2[] = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = rear rump, 1 = front chest
    const z = (t - 0.48) * 0.38;
    const belly = Math.sin(Math.pow(t, 0.85) * Math.PI);
    const rumpBulge = Math.exp(-Math.pow((t - 0.22) * 4.5, 2)) * 0.018;
    const chestBulge = Math.exp(-Math.pow((t - 0.78) * 4.2, 2)) * 0.022;
    const r = Math.max(0.012, belly * 0.095 + rumpBulge + chestBulge);
    pts.push(new THREE.Vector2(r, z));
  }
  const g = new THREE.LatheGeometry(pts, 18);
  g.rotateX(Math.PI / 2);
  // Gently narrow laterally & deepen chest vertically for feline silhouette
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) * 0.84);
    pos.setY(i, pos.getY(i) * 1.04);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const CAT_OBSTACLES: ReadonlyArray<readonly [number, number, number]> = [
  [-1.65, -0.45, 0.9], // Painted bench
  [0.8, 0.08, 0.62], // Hero lily bed
  [-0.25, -1.25, 0.58], // Mid lily bed
  [-1.15, 0.35, 0.52], // Left lily bed
  [-2.3, -3.1, 0.52], // Overhanging tree trunk
];

/** Avoid flower beds, stone wall, bench, props, and cottage bounds cleanly */
function clampCatGardenPos(
  pos: THREE.Vector3,
  knockedProps?: Array<{ x: number; z: number; radius: number }>
): void {
  pos.x = clamp(pos.x, -1.35, 3.05);
  pos.z = clamp(pos.z, -3.35, 1.95);

  // Cottage body wall avoidance (x > 2.25 && z < -3.3)
  if (pos.x > 2.25 && pos.z < -3.3) {
    if (pos.x - 2.25 < -3.3 - pos.z) pos.x = 2.25;
    else pos.z = -3.3;
  }

  for (let i = 0; i < CAT_OBSTACLES.length; i++) {
    const [cx, cz, rad] = CAT_OBSTACLES[i];
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d = Math.hypot(dx, dz);
    if (d < rad && d > 0.0005) {
      pos.x = cx + (dx / d) * rad;
      pos.z = cz + (dz / d) * rad;
    }
  }

  if (knockedProps) {
    for (let i = 0; i < knockedProps.length; i++) {
      const pr = knockedProps[i];
      const dx = pos.x - pr.x;
      const dz = pos.z - pr.z;
      const minR = pr.radius + 0.14;
      const d = Math.hypot(dx, dz);
      if (d < minR && d > 0.0005) {
        pos.x = pr.x + (dx / d) * minR;
        pos.z = pr.z + (dz / d) * minR;
      }
    }
  }
}

/** Blend tangential avoidance steering around nearby obstacles so cat walks gracefully around flower beds */
function steerAroundObstacles(
  pos: THREE.Vector3,
  dirX: number,
  dirZ: number,
  outSteer: THREE.Vector2,
  knockedProps?: Array<{ x: number; z: number; radius: number }>
): void {
  let sx = dirX;
  let sz = dirZ;

  const applyCircleAvoid = (cx: number, cz: number, rad: number) => {
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d = Math.hypot(dx, dz);
    const lookAhead = rad + 0.42;
    if (d < lookAhead && d > 0.001) {
      const nx = dx / d;
      const nz = dz / d;
      const approach = -(dirX * nx + dirZ * nz);
      if (approach > -0.15) {
        const w = (1 - d / lookAhead) * (1.2 + Math.max(0, approach));
        // Tangent direction chosen to preserve current forward intent
        const tx = -nz;
        const tz = nx;
        const sign = tx * dirX + tz * dirZ >= 0 ? 1 : -1;
        sx += (tx * sign * 1.45 + nx * 0.7) * w;
        sz += (tz * sign * 1.45 + nz * 0.7) * w;
      }
    }
  };

  for (let i = 0; i < CAT_OBSTACLES.length; i++) {
    applyCircleAvoid(CAT_OBSTACLES[i][0], CAT_OBSTACLES[i][1], CAT_OBSTACLES[i][2]);
  }
  if (knockedProps) {
    for (let i = 0; i < knockedProps.length; i++) {
      applyCircleAvoid(knockedProps[i].x, knockedProps[i].z, knockedProps[i].radius + 0.14);
    }
  }

  const len = Math.hypot(sx, sz) || 1;
  outSteer.set(sx / len, sz / len);
}

export function GardenCat({
  wind,
  pointerRef,
  inputChannelRef,
  knockedPropsRef,
  litLanternsRef,
  butterflyPosRef,
  beePosRef,
  lightStateRef,
  toyStateRef,
  paused,
  onDiscover,
}: CatProps) {
  const { gl } = useThree();
  const rootRef = useRef<THREE.Group>(null!);
  const bodyPivotRef = useRef<THREE.Group>(null!);
  const neckHeadRef = useRef<THREE.Group>(null!);
  const leftEarRef = useRef<THREE.Group>(null!);
  const rightEarRef = useRef<THREE.Group>(null!);
  const eyeLeftRef = useRef<THREE.Group>(null!);
  const eyeRightRef = useRef<THREE.Group>(null!);
  const pupilLeftRef = useRef<THREE.Mesh>(null!);
  const pupilRightRef = useRef<THREE.Mesh>(null!);

  // 4 jointed legs: upper + lower pivot
  const legUpperRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const legLowerRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  // 5-segment articulated tail chain
  const tailSegRefs = useRef<Array<THREE.Group | null>>([null, null, null, null, null]);

  const posRef = useRef(new THREE.Vector3(1.62, getTerrainHeight(1.62, 0.08), 0.08));
  const prevStepPosRef = useRef(new THREE.Vector3(1.62, 0, 0.08));
  const stuckTimerRef = useRef(0);
  const startleCooldownRef = useRef(0);
  const attentionRef = useRef(0);
  const handPetCooldownRef = useRef(0);
  const lastKnockSeqRef = useRef(0);
  const sniffTargetPropRef = useRef(false);
  const yawRef = useRef(-0.74);
  const targetRef = useRef(new THREE.Vector3(1.62, 0, 0.08));
  const stateRef = useRef<CatState>('sit');
  const timerRef = useRef(4.5);
  const clockRef = useRef(0);
  const walkPhaseRef = useRef(0);
  const purrTimerRef = useRef(0);
  const blinkTimerRef = useRef(2.8);
  const pounceProgressRef = useRef(0);
  const pounceHitRef = useRef(false);
  const ballPounceCooldownRef = useRef(0);
  const pounceStartRef = useRef(new THREE.Vector3());
  const velRef = useRef(new THREE.Vector2(0, 0));

  // Scratch vectors (zero allocations in useFrame)
  const scratchDiff = useMemo(() => new THREE.Vector3(), []);
  const scratchLook = useMemo(() => new THREE.Vector3(), []);
  const scratchSteer = useMemo(() => new THREE.Vector2(), []);

  const furTextures = useMemo(() => {
    const tex = makeFurTextures();
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    tex.map.anisotropy = aniso;
    tex.normalMap.anisotropy = aniso;
    return tex;
  }, [gl]);

  const geos = useMemo(() => {
    const torso = buildSculptedTorsoGeo();
    const chestFluff = new THREE.SphereGeometry(0.082, 14, 12);
    const head = new THREE.SphereGeometry(0.088, 16, 14);
    const cheek = new THREE.SphereGeometry(0.036, 10, 8);
    const muzzle = new THREE.SphereGeometry(0.032, 10, 8);
    const nose = new THREE.ConeGeometry(0.011, 0.012, 3);
    const earOuter = new THREE.ConeGeometry(0.029, 0.068, 4);
    const earInner = new THREE.ConeGeometry(0.017, 0.046, 3);
    const eyeSclera = new THREE.SphereGeometry(0.016, 10, 8);
    const pupil = new THREE.SphereGeometry(0.011, 8, 8);
    const limbUpper = new THREE.CapsuleGeometry(0.024, 0.082, 4, 8);
    const limbLower = new THREE.CapsuleGeometry(0.019, 0.078, 4, 8);
    const paw = new THREE.SphereGeometry(0.024, 10, 8);
    const tailSeg = new THREE.CapsuleGeometry(0.017, 0.056, 4, 8);
    const whisker = new THREE.CylinderGeometry(0.001, 0.0004, 0.082, 4);
    const collar = new THREE.TorusGeometry(0.058, 0.009, 6, 16);
    const hitProxy = new THREE.SphereGeometry(0.24, 10, 8);
    return {
      torso,
      chestFluff,
      head,
      cheek,
      muzzle,
      nose,
      earOuter,
      earInner,
      eyeSclera,
      pupil,
      limbUpper,
      limbLower,
      paw,
      tailSeg,
      whisker,
      collar,
      hitProxy,
    };
  }, []);

  const mats = useMemo(() => {
    const useWebGpu = isWebGpuRenderer(gl);
    const tsl = useWebGpu ? getLoadedTslLibrary() : null;
    const addFurRim = (mat: THREE.MeshStandardMaterial, key: string) => {
      if (useWebGpu && tsl) {
        const hex = `#${mat.color.getHexString()}`;
        return tsl.createTslCatFurMaterial(
          hex,
          mat.map ?? undefined,
          mat.normalMap ?? undefined,
          mat.roughness
        );
      }
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          float furRim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5);
          gl_FragColor.rgb += vec3(0.24, 0.18, 0.11) * furRim;
          #include <dithering_fragment>
          `
        );
      };
      return mat;
    };

    const fur = addFurRim(
      new THREE.MeshStandardMaterial({
        map: furTextures.map,
        normalMap: furTextures.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.84,
        metalness: 0.02,
      }),
      'cat-fur-primary-v1'
    );

    const creamFur = addFurRim(
      new THREE.MeshStandardMaterial({
        color: '#f2e4cb',
        normalMap: furTextures.normalMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughness: 0.86,
        metalness: 0.01,
      }),
      'cat-fur-cream-v1'
    );

    const earTip = new THREE.MeshStandardMaterial({
      color: '#8f4b22',
      roughness: 0.85,
    });
    const pink = new THREE.MeshStandardMaterial({
      color: '#dea19e',
      roughness: 0.62,
    });
    const eyeIris = new THREE.MeshPhysicalMaterial({
      color: '#6e9a46',
      emissive: '#314f18',
      emissiveIntensity: 0.25,
      roughness: 0.14,
      clearcoat: 1.0,
    });
    const pupilMat = new THREE.MeshBasicMaterial({ color: '#111111' });
    const whiskerMat = new THREE.MeshStandardMaterial({
      color: '#f7f1e5',
      roughness: 0.5,
      transparent: true,
      opacity: 0.88,
    });
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#7e362c',
      roughness: 0.65,
    });
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    return { fur, creamFur, earTip, pink, eyeIris, pupilMat, whiskerMat, ribbonMat, hitMat };
  }, [furTextures]);

  useEffect(() => {
    return () => {
      furTextures.map.dispose();
      furTextures.normalMap.dispose();
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [furTextures, geos, mats]);

  const chooseNextBehavior = (nightFactor: number) => {
    const pos = posRef.current;

    // Night: seek nearest lit lantern's warm golden pool or cottage porch glow
    if (nightFactor > 0.65) {
      let restX = 2.12;
      let restZ = -1.85;
      const lanterns = litLanternsRef?.current;
      if (lanterns) {
        let bestDSq = 9999;
        for (let i = 0; i < lanterns.length; i++) {
          const ln = lanterns[i];
          if (ln.active && ln.glow > 0.25 && ln.pos.y < 1.2) {
            const dSq = pos.distanceToSquared(ln.pos);
            if (dSq < bestDSq) {
              bestDSq = dSq;
              restX = ln.pos.x - 0.34;
              restZ = ln.pos.z + 0.26;
            }
          }
        }
      }
      if (Math.hypot(pos.x - restX, pos.z - restZ) > 0.42) {
        targetRef.current.set(restX, getTerrainHeight(restX, restZ), restZ);
        clampCatGardenPos(targetRef.current);
        stateRef.current = 'walk';
        timerRef.current = 4.5;
      } else {
        stateRef.current = 'nap';
        timerRef.current = 8.0;
      }
      return;
    }

    const r = Math.random();
    if (r < 0.24) {
      stateRef.current = 'sit';
      timerRef.current = 3.8 + Math.random() * 2.8;
    } else if (r < 0.42) {
      stateRef.current = 'groom';
      timerRef.current = 3.2 + Math.random() * 1.8;
    } else if (r < 0.55) {
      stateRef.current = 'stretch';
      timerRef.current = 2.6;
    } else if (r < 0.69) {
      // Ambush / sniff near lily bed perimeter without trampling stems
      targetRef.current.set(1.42, getTerrainHeight(1.42, 0.35), 0.35);
      stateRef.current = 'walk';
      timerRef.current = 4.5;
    } else if (r < 0.83) {
      // Roam across the trimmed open sunlit cat clearing & garden front turf
      const spots: Array<[number, number]> = [
        [1.78, 0.48],
        [2.22, -0.25],
        [1.45, 0.95],
        [0.45, 1.18],
        [1.95, 1.05],
        [1.52, -0.82],
      ];
      const [nx, nz] = spots[Math.floor(Math.random() * spots.length)];
      targetRef.current.set(nx, getTerrainHeight(nx, nz), nz);
      clampCatGardenPos(targetRef.current);
      stateRef.current = 'walk';
      timerRef.current = 4.5;
    } else if (r < 0.92) {
      // Playful mood: trot over to bat an upright prop near the clearing
      const props = knockedPropsRef?.current?.props;
      const upright = props ? props.filter((p) => !p.tipped && !p.recovering && p.cooldown <= 0) : [];
      if (upright.length > 0 && Math.random() < 0.55) {
        const pick = upright[Math.floor(Math.random() * upright.length)];
        targetRef.current.set(pick.x - 0.28, getTerrainHeight(pick.x - 0.28, pick.z), pick.z);
        stateRef.current = 'trot';
        timerRef.current = 3.2;
      } else {
        stateRef.current = 'watch';
        timerRef.current = 3.6;
      }
    } else {
      stateRef.current = 'nap';
      timerRef.current = 5.5;
    }
  };

  useFrame((_, dt) => {
    if (paused) return;

    const safeDt = Math.min(dt, 0.05);
    clockRef.current += safeDt;
    const t = clockRef.current;

    const pos = posRef.current;
    const ptr = pointerRef.current;
    const toy = toyStateRef.current;
    const night = lightStateRef.current.nightFactor;

    startleCooldownRef.current = Math.max(0, startleCooldownRef.current - safeDt);
    attentionRef.current = Math.max(0, attentionRef.current - safeDt);
    if (purrTimerRef.current > 0) purrTimerRef.current = Math.max(0, purrTimerRef.current - safeDt);
    if (handPetCooldownRef.current > 0) handPetCooldownRef.current = Math.max(0, handPetCooldownRef.current - safeDt);
    if (ballPounceCooldownRef.current > 0) ballPounceCooldownRef.current = Math.max(0, ballPounceCooldownRef.current - safeDt);

    // Stage 6 hand tracking pet & call interaction
    const ch = inputChannelRef?.current;
    if (ch?.handActive) {
      const hd = Math.hypot(ch.handWorldX - pos.x, ch.handWorldZ - pos.z);
      if (hd < 0.42 && ch.cursorSpeed < 1.2 && handPetCooldownRef.current <= 0) {
        purrTimerRef.current = 3.0;
        gardenAudio.play('purr');
        attentionRef.current = 1.5;
        handPetCooldownRef.current = 2.6;
        if (stateRef.current === 'nap') {
          stateRef.current = 'stretch';
          timerRef.current = 2.2;
        }
      }
    }
    blinkTimerRef.current -= safeDt;
    if (blinkTimerRef.current < -0.18) {
      blinkTimerRef.current = purrTimerRef.current > 0 ? 1.6 : 2.6 + Math.random() * 3.5;
    }

    // Stage 3: React with startle -> pause -> curious sniff whenever any prop gets tipped
    const kp = knockedPropsRef?.current;
    if (kp && kp.lastKnocked.seq !== lastKnockSeqRef.current) {
      lastKnockSeqRef.current = kp.lastKnocked.seq;
      if (stateRef.current !== 'startled') {
        stateRef.current = 'startled';
        timerRef.current = 0.7;
        targetRef.current.set(
          kp.lastKnocked.x - 0.34,
          getTerrainHeight(kp.lastKnocked.x - 0.34, kp.lastKnocked.z),
          kp.lastKnocked.z
        );
        sniffTargetPropRef.current = true;
      }
    }

    // 1. Reactive triggers (Wind startle, Feather Wand, Yarn Ball, Treat)
    const gustStrength = Math.abs(wind.sample(pos.x));
    if (gustStrength > 1.85 && startleCooldownRef.current <= 0 && attentionRef.current <= 0 && stateRef.current !== 'startled' && stateRef.current !== 'pounce') {
      stateRef.current = 'startled';
      timerRef.current = 0.95;
      startleCooldownRef.current = 4;
    }

    // Feather wand interaction
    if (attentionRef.current <= 0 && !toy.treatActive && toy.featherActive && stateRef.current !== 'pounce' && stateRef.current !== 'startled') {
      const featherDist = Math.hypot(toy.featherPos.x - pos.x, toy.featherPos.z - pos.z);
      const featherSpeed = toy.featherVel.length();
      targetRef.current.copy(toy.featherPos);
      clampCatGardenPos(targetRef.current, kp?.props);
      if (featherDist < 0.72 && (featherSpeed > 0.65 || stateRef.current === 'stalk')) {
        if (stateRef.current !== 'stalk') {
          stateRef.current = 'stalk';
          timerRef.current = 0.9;
        }
      } else if (featherDist > 0.45) {
        stateRef.current = featherDist > 1.1 ? 'trot' : 'walk';
        timerRef.current = 0.4;
      }
    } else if (attentionRef.current <= 0 && !toy.treatActive && toy.ballActive && stateRef.current !== 'pounce' && stateRef.current !== 'startled') {
      const ballSpeed = toy.ballVel.length();
      const ballDist = Math.hypot(toy.ballPos.x - pos.x, toy.ballPos.z - pos.z);
      if (ballSpeed > 0.08 || ballDist > 0.42 || ballPounceCooldownRef.current <= 0) {
        targetRef.current.copy(toy.ballPos);
        clampCatGardenPos(targetRef.current, kp?.props);
        if (ballDist < 0.46 && ballSpeed < 0.45 && ballPounceCooldownRef.current <= 0) {
          // Playful bat pounce on settled/slow ball with cooldown so she doesn't loop in place!
          ballPounceCooldownRef.current = 2.4;
          stateRef.current = 'pounce';
          pounceProgressRef.current = 0;
          pounceHitRef.current = false;
          pounceStartRef.current.copy(pos);
          timerRef.current = 0.7;
        } else if (ballDist > 0.48 && Math.hypot(targetRef.current.x - pos.x, targetRef.current.z - pos.z) < 0.18) {
          stateRef.current = 'watch';
          timerRef.current = 1.2;
          attentionRef.current = 1.2;
        } else if (ballDist > 0.42) {
          stateRef.current = ballSpeed > 0.4 ? 'trot' : 'walk';
          timerRef.current = 0.35;
        }
      }
    } else if (attentionRef.current <= 0 && toy.treatActive && stateRef.current !== 'pounce' && stateRef.current !== 'startled') {
      targetRef.current.copy(toy.treatPos);
      clampCatGardenPos(targetRef.current, kp?.props);
      const treatDist = Math.hypot(targetRef.current.x - pos.x, targetRef.current.z - pos.z);
      if (treatDist > 0.24) {
        targetRef.current.copy(toy.treatPos);
        clampCatGardenPos(targetRef.current, kp?.props);
        stateRef.current = 'trot';
        timerRef.current = 0.4;
      } else {
        stateRef.current = 'sniff';
        timerRef.current = 2.0;
        toy.treatActive = false;
        gardenAudio.play('meow');
      }
    }

    timerRef.current -= safeDt;
    if (timerRef.current <= 0 && stateRef.current !== 'pounce' && stateRef.current !== 'stalk') {
      if (sniffTargetPropRef.current && stateRef.current === 'startled') {
        sniffTargetPropRef.current = false;
        stateRef.current = 'walk';
        timerRef.current = 3.0;
      } else if (stateRef.current === 'walk' && Math.hypot(pos.x - 1.42, pos.z - 0.35) < 0.28) {
        stateRef.current = 'sniff';
        timerRef.current = 3.2;
      } else {
        chooseNextBehavior(night);
      }
    }

    // Playful bat when cat walks right next to an upright prop
    if (kp && (stateRef.current === 'trot' || stateRef.current === 'pounce')) {
      for (let i = 0; i < kp.props.length; i++) {
        const pr = kp.props[i];
        if (!pr.tipped && !pr.recovering && pr.cooldown <= 0) {
          const pd = Math.hypot(pr.x - pos.x, pr.z - pos.z);
          if (pd < pr.radius + 0.36 && (stateRef.current === 'pounce' || Math.hypot(targetRef.current.x - (pr.x - 0.28), targetRef.current.z - pr.z) < 0.2)) {
            kp.catBatTrigger.pending = true;
            kp.catBatTrigger.id = pr.id;
            kp.catBatTrigger.impulseX = pr.x - pos.x;
            kp.catBatTrigger.impulseZ = pr.z - pos.z;
            stateRef.current = 'sit';
            timerRef.current = 1.6;
            break;
          }
        }
      }
    }

    // 2. Locomotion & Heading Update
    let speed = 0;
    let bodyDrop = 0;
    let bodyPitch = 0;
    let bodyRoll = 0;
    let headPitch = 0;
    let headYaw = 0;
    let hopY = 0;

    const st = stateRef.current;

    if (st === 'walk' || st === 'trot') {
      const maxSpeed = st === 'trot' ? 1.15 : 0.62;
      scratchDiff.subVectors(targetRef.current, pos);
      scratchDiff.y = 0;
      const dist = scratchDiff.length();
      if (dist > 0.16) {
        const rawDirX = scratchDiff.x / dist;
        const rawDirZ = scratchDiff.z / dist;
        steerAroundObstacles(pos, rawDirX, rawDirZ, scratchSteer, kp?.props);

        const desiredSpeed = Math.min(maxSpeed, dist * 2.15);
        const goalVx = scratchSteer.x * desiredSpeed;
        const goalVz = scratchSteer.y * desiredSpeed;
        const accelAlpha = clamp(safeDt * 6.5, 0, 1);
        velRef.current.x += (goalVx - velRef.current.x) * accelAlpha;
        velRef.current.y += (goalVz - velRef.current.y) * accelAlpha;

        const velMag = velRef.current.length();
        const prevYaw = yawRef.current;
        if (velMag > 0.04) {
          const desiredYaw = Math.atan2(velRef.current.x, velRef.current.y);
          const yawDelta = angleDiff(desiredYaw, yawRef.current);
          yawRef.current += yawDelta * clamp(safeDt * 7.2, 0, 1);
          // Lean subtly into turns while trotting
          bodyRoll = clamp(-yawDelta * velMag * 0.16, -0.14, 0.14);
        }

        prevStepPosRef.current.copy(pos);
        pos.x += velRef.current.x * safeDt;
        pos.z += velRef.current.y * safeDt;
        clampCatGardenPos(pos, kp?.props);

        // Actual moved ground distance drives paw stride cleanly (never skates against obstacles)
        const stepDist = Math.hypot(pos.x - prevStepPosRef.current.x, pos.z - prevStepPosRef.current.z);
        speed = stepDist / Math.max(0.004, safeDt);
        if (speed < 0.025 && velMag > 0.12) {
          // Blocked despite tangential steer -> nudge away gracefully & yield
          stuckTimerRef.current += safeDt;
          if (stuckTimerRef.current > 0.7) {
            stuckTimerRef.current = 0;
            velRef.current.set(0, 0);
            yawRef.current = prevYaw;
            targetRef.current.set(1.78, getTerrainHeight(1.78, 0.48), 0.48);
            // Give the current obstacle a wide berth before pursuing again.
            targetRef.current.set(pos.x + Math.cos(yawRef.current) * 0.6, 0, pos.z - Math.sin(yawRef.current) * 0.6);
            clampCatGardenPos(targetRef.current, kp?.props);
            stateRef.current = 'walk';
            attentionRef.current = 1.2;
            timerRef.current = 1.2;
          }
        } else {
          stuckTimerRef.current = 0;
        }
      } else {
        stuckTimerRef.current = 0;
        velRef.current.multiplyScalar(Math.max(0, 1 - safeDt * 9));
        stateRef.current = toy.treatActive ? 'sniff' : 'sit';
        timerRef.current = 3.2;
      }
    } else if (st === 'stalk') {
      velRef.current.multiplyScalar(Math.max(0, 1 - safeDt * 10));
      scratchDiff.subVectors(targetRef.current, pos);
      scratchDiff.y = 0;
      const dist = scratchDiff.length();
      if (dist > 0.05) {
        const desiredYaw = Math.atan2(scratchDiff.x, scratchDiff.z);
        yawRef.current += angleDiff(desiredYaw, yawRef.current) * clamp(safeDt * 8, 0, 1);
      }
      bodyDrop = -0.055;
      bodyPitch = 0.08;
      // Classic hip-wiggle right before spring!
      bodyRoll = Math.sin(t * 20) * 0.075;
      headPitch = -0.14;
      if (timerRef.current <= 0.12) {
        stateRef.current = 'pounce';
        pounceProgressRef.current = 0;
        pounceHitRef.current = false;
        pounceStartRef.current.copy(pos);
        timerRef.current = 0.65;
      }
    } else if (st === 'pounce') {
      velRef.current.set(0, 0);
      pounceProgressRef.current = clamp(pounceProgressRef.current + safeDt * 1.9, 0, 1);
      const p = pounceProgressRef.current;
      // Forward incremental step along unobstructed heading instead of hard target snap
      const hopStep = 0.46 * safeDt * 1.9;
      pos.x += Math.sin(yawRef.current) * hopStep;
      pos.z += Math.cos(yawRef.current) * hopStep;
      clampCatGardenPos(pos, kp?.props);
      hopY = Math.sin(p * Math.PI) * 0.21;
      bodyPitch = (0.5 - p) * 0.62;

      // Knock yarn ball if active near pounce peak/landing
      if (toy.ballActive && !pounceHitRef.current && p > 0.55) {
        const bDist = Math.hypot(toy.ballPos.x - pos.x, toy.ballPos.z - pos.z);
        if (bDist < 0.48) {
          pounceHitRef.current = true;
          toy.ballVel.set(
            Math.sin(yawRef.current) * 1.65 + (Math.random() - 0.5) * 0.5,
            0.95,
            Math.cos(yawRef.current) * 1.65 + (Math.random() - 0.5) * 0.5
          );
          onDiscover?.('The cat pounced and batted the yarn ball across the lawn.');
        }
      }
      if (p >= 1) {
        stateRef.current = 'sit';
        timerRef.current = 2.4;
      }
    } else if (st === 'sit') {
      bodyDrop = -0.025;
      bodyPitch = -0.34;
      headPitch = 0.28 + Math.sin(t * 0.9) * 0.04;
      if (ptr.inside && ptr.speed < 120) {
        const yawToCursor = Math.atan2(ptr.worldX - pos.x, ptr.worldZ - pos.z);
        headYaw = clamp(angleDiff(yawToCursor, yawRef.current), -0.75, 0.75);
      } else {
        headYaw = Math.sin(t * 0.55) * 0.35;
      }
    } else if (st === 'groom') {
      bodyDrop = -0.035;
      bodyPitch = -0.24;
      headPitch = 0.52 + Math.sin(t * 5.2) * 0.14;
      headYaw = 0.38;
    } else if (st === 'stretch') {
      const s = Math.sin(clamp((2.6 - timerRef.current) / 2.6, 0, 1) * Math.PI);
      bodyDrop = -0.048 * s;
      bodyPitch = 0.26 * s;
      headPitch = -0.25 * s;
    } else if (st === 'nap') {
      bodyDrop = -0.115;
      bodyRoll = 0.12;
      headPitch = 0.22;
      headYaw = 0.65;
    } else if (st === 'sniff') {
      const lookYaw = Math.atan2(0.8 - pos.x, 0.1 - pos.z);
      yawRef.current += angleDiff(lookYaw, yawRef.current) * clamp(safeDt * 4, 0, 1);
      bodyPitch = 0.16;
      headPitch = 0.32 + Math.sin(t * 6.5) * 0.05;
    } else if (st === 'watch') {
      const targetPt =
        Math.hypot(butterflyPosRef.current.x - pos.x, butterflyPosRef.current.z - pos.z) < 2.2
          ? butterflyPosRef.current
          : beePosRef.current;
      scratchLook.copy(targetPt);
      const lookYaw = Math.atan2(scratchLook.x - pos.x, scratchLook.z - pos.z);
      yawRef.current += angleDiff(lookYaw, yawRef.current) * clamp(safeDt * 4.5, 0, 1);
      headPitch = clamp(-(scratchLook.y - (pos.y + 0.25)) * 0.55, -0.55, 0.25);
      bodyDrop = -0.025;
      bodyPitch = -0.32;
    } else if (st === 'startled') {
      hopY = Math.max(0, Math.sin(clamp(timerRef.current / 0.95, 0, 1) * Math.PI) * 0.09);
      bodyPitch = -0.1;
      headPitch = -0.18;
    }

    // 3. Apply Terrain Height & Full Pitch/Roll Terrain Slope Align
    const groundY = getTerrainHeight(pos.x, pos.z);
    const sinY = Math.sin(yawRef.current);
    const cosY = Math.cos(yawRef.current);
    const fwdH = getTerrainHeight(pos.x + sinY * 0.16, pos.z + cosY * 0.16);
    const rightH = getTerrainHeight(pos.x + cosY * 0.12, pos.z - sinY * 0.12);
    const slopePitch = clamp(-((fwdH - groundY) / 0.16) * 0.55, -0.28, 0.28);
    const slopeRoll = clamp(-((rightH - groundY) / 0.12) * 0.35, -0.18, 0.18);

    pos.y = groundY;
    if (rootRef.current) {
      rootRef.current.userData.behavior = stateRef.current;
      rootRef.current.userData.behaviorTime = timerRef.current;
      rootRef.current.position.set(pos.x, groundY + hopY, pos.z);
      rootRef.current.rotation.y = yawRef.current;
    }

    if (bodyPivotRef.current) {
      const breathe = 1 + Math.sin(t * 2.2) * (st === 'nap' ? 0.024 : 0.014);
      const purrVib = purrTimerRef.current > 0 ? Math.sin(t * 28) * 0.008 : 0;
      bodyPivotRef.current.position.y = 0.205 + bodyDrop + purrVib;
      bodyPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyPivotRef.current.rotation.x,
        bodyPitch + slopePitch,
        clamp(safeDt * 8, 0, 1)
      );
      bodyPivotRef.current.rotation.z = THREE.MathUtils.lerp(
        bodyPivotRef.current.rotation.z,
        bodyRoll + slopeRoll,
        clamp(safeDt * 8, 0, 1)
      );
      bodyPivotRef.current.scale.set(1, breathe, 1);
    }

    if (neckHeadRef.current) {
      neckHeadRef.current.rotation.x = THREE.MathUtils.lerp(
        neckHeadRef.current.rotation.x,
        headPitch - bodyPitch * 0.72,
        clamp(safeDt * 8, 0, 1)
      );
      neckHeadRef.current.rotation.y = THREE.MathUtils.lerp(
        neckHeadRef.current.rotation.y,
        headYaw,
        clamp(safeDt * 8, 0, 1)
      );
    }

    // 4. Ears + Eyes (blink + pupil dilation)
    const earTwitchL = Math.pow(Math.max(0, Math.sin(t * 2.3 + 0.5)), 12) * 0.25;
    const earTwitchR = Math.pow(Math.max(0, Math.sin(t * 1.9 + 2.1)), 12) * 0.25;
    const earFlatten = st === 'startled' || st === 'stalk' ? 0.35 : 0;
    if (leftEarRef.current) leftEarRef.current.rotation.z = 0.32 + earFlatten + earTwitchL;
    if (rightEarRef.current) rightEarRef.current.rotation.z = -0.32 - earFlatten - earTwitchR;

    const blinking = blinkTimerRef.current < 0;
    const eyeScaleY = blinking ? 0.12 : st === 'nap' ? 0.08 : 1.0;
    if (eyeLeftRef.current) eyeLeftRef.current.scale.y = eyeScaleY;
    if (eyeRightRef.current) eyeRightRef.current.scale.y = eyeScaleY;

    // Narrow vertical slit pupils in sunlight; rounder pupils in night/excitement
    const pupilW = clamp(0.32 + night * 0.45 + (st === 'stalk' || st === 'pounce' ? 0.22 : 0), 0.28, 0.88);
    if (pupilLeftRef.current) pupilLeftRef.current.scale.set(pupilW, 0.92, 0.55);
    if (pupilRightRef.current) pupilRightRef.current.scale.set(pupilW, 0.92, 0.55);

    // Night eye reflection boost
    mats.eyeIris.emissiveIntensity = 0.22 + night * 0.85;

    // 5. Jointed Leg Gait & Poses driven purely by true ground speed (no frozen walking in place)
    walkPhaseRef.current += (st === 'walk' || st === 'trot' ? speed * 8.8 : 0) * safeDt;
    const wp = walkPhaseRef.current;

    for (let i = 0; i < 4; i++) {
      const upper = legUpperRefs.current[i];
      const lower = legLowerRefs.current[i];
      if (!upper || !lower) continue;

      const isFront = i < 2;
      const side = i % 2 === 0 ? 1 : -1;
      let uRot = 0;
      let lRot = 0;

      if (st === 'walk' || st === 'trot') {
        const phaseOffset = isFront ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI * 0.72 : Math.PI * 1.72;
        const swing = Math.sin(wp + phaseOffset) * (st === 'trot' ? 0.58 : 0.42);
        uRot = swing;
        lRot = Math.max(-0.55, -Math.cos(wp + phaseOffset) * 0.42);
      } else if (st === 'sit' || st === 'watch') {
        if (isFront) {
          uRot = 0.28;
          lRot = -0.14;
        } else {
          uRot = -1.08;
          lRot = 1.48;
        }
      } else if (st === 'groom') {
        if (i === 0) {
          uRot = -0.65;
          lRot = 0.85 + Math.sin(t * 5.2) * 0.22;
        } else if (i === 1) {
          uRot = 0.22;
          lRot = -0.12;
        } else {
          uRot = -1.08;
          lRot = 1.48;
        }
      } else if (st === 'stretch') {
        uRot = isFront ? -0.78 : 0.22;
        lRot = isFront ? 0.15 : -0.12;
      } else if (st === 'nap') {
        uRot = isFront ? -1.12 : -1.25;
        lRot = isFront ? 1.45 : 1.52;
      } else if (st === 'stalk') {
        uRot = isFront ? -0.35 : -0.75;
        lRot = isFront ? 0.52 : 0.88;
      } else if (st === 'pounce') {
        const ext = Math.sin(pounceProgressRef.current * Math.PI);
        uRot = isFront ? -0.82 * ext : 0.72 * ext;
        lRot = 0.25;
      }

      upper.rotation.x = THREE.MathUtils.lerp(upper.rotation.x, uRot, clamp(safeDt * 10, 0, 1));
      lower.rotation.x = THREE.MathUtils.lerp(lower.rotation.x, lRot, clamp(safeDt * 10, 0, 1));
    }

    // 6. 5-Segment Articulated Tail Chain
    const tailWagSpeed = st === 'nap' ? 1.1 : st === 'stalk' ? 8.5 : st === 'startled' ? 14 : 2.8;
    const tailAmp = st === 'nap' ? 0.04 : st === 'stalk' ? 0.22 : st === 'startled' ? 0.28 : 0.16;
    const tailLiftBase = st === 'sit' || st === 'nap' ? 0.42 : purrTimerRef.current > 0 ? -0.58 : -0.32;

    for (let s = 0; s < 5; s++) {
      const seg = tailSegRefs.current[s];
      if (!seg) continue;
      if (s === 0) {
        seg.rotation.x = THREE.MathUtils.lerp(seg.rotation.x, tailLiftBase, clamp(safeDt * 5, 0, 1));
      } else {
        seg.rotation.x = THREE.MathUtils.lerp(
          seg.rotation.x,
          st === 'nap' ? 0.35 : purrTimerRef.current > 0 ? -0.18 : 0.1,
          clamp(safeDt * 5, 0, 1)
        );
      }
      seg.rotation.z =
        st === 'nap'
          ? 0.38
          : Math.sin(t * tailWagSpeed - s * 0.65) * tailAmp * (1 + s * 0.18);
    }
  });

  const legOffsets: Array<{ pos: [number, number, number]; creamLower: boolean }> = [
    { pos: [-0.048, -0.025, 0.115], creamLower: true }, // Front-Left
    { pos: [0.048, -0.025, 0.115], creamLower: true }, // Front-Right
    { pos: [-0.052, -0.02, -0.11], creamLower: false }, // Back-Left
    { pos: [0.052, -0.02, -0.11], creamLower: false }, // Back-Right
  ];

  return (
    <group
      ref={rootRef}
      name="garden-cat"
      position={[1.62, getTerrainHeight(1.62, 0.08), 0.08]}
      rotation={[0, -0.74, 0]}
      scale={1.16}
      onClick={(e) => {
        e.stopPropagation();
        purrTimerRef.current = 3.2;
        gardenAudio.play('purr');
        attentionRef.current = 2.6;
        velRef.current.set(0, 0);
        stateRef.current = 'stretch';
        timerRef.current = 2.6;
        onDiscover?.('You petted the cottage cat — she slow-blinked and curled her tail warmly.');
      }}
      onPointerEnter={() => {
        document.body.style.cursor = 'pointer';
      }}
      onPointerLeave={() => {
        document.body.style.cursor = '';
      }}
    >
      {/* Generous invisible hit proxy so clicking works smoothly in any posture */}
      <mesh geometry={geos.hitProxy} material={mats.hitMat} position={[0, 0.22, 0]} />

      <group ref={bodyPivotRef} position={[0, 0.205, 0]}>
        {/* Sculpted feline torso + fluffy cream chest bib */}
        <mesh geometry={geos.torso} material={mats.fur} castShadow receiveShadow />
        <mesh
          geometry={geos.chestFluff}
          material={mats.creamFur}
          position={[0, -0.015, 0.14]}
          scale={[0.82, 0.92, 0.72]}
          castShadow
        />
        {/* Cozy burgundy ribbon collar */}
        <mesh
          geometry={geos.collar}
          material={mats.ribbonMat}
          position={[0, 0.052, 0.165]}
          rotation={[0.52, 0, 0]}
        />

        {/* Neck & Head Assembly */}
        <group ref={neckHeadRef} position={[0, 0.088, 0.185]}>
          <mesh geometry={geos.head} material={mats.fur} scale={[1.05, 0.96, 1.02]} castShadow />
          {/* Creamy muzzle cheeks + whisker pads */}
          <mesh geometry={geos.muzzle} material={mats.creamFur} position={[0, -0.022, 0.072]} scale={[1.15, 0.82, 0.85]} />
          <mesh geometry={geos.cheek} material={mats.creamFur} position={[-0.036, -0.026, 0.058]} />
          <mesh geometry={geos.cheek} material={mats.creamFur} position={[0.036, -0.026, 0.058]} />

          {/* Soft pink nose */}
          <mesh
            geometry={geos.nose}
            material={mats.pink}
            position={[0, -0.008, 0.098]}
            rotation={[Math.PI * 0.65, 0, 0]}
          />

          {/* Pointed ears with inner pink concha */}
          <group ref={leftEarRef} position={[-0.054, 0.072, 0.005]} rotation={[0.14, -0.25, 0.32]}>
            <mesh geometry={geos.earOuter} material={mats.fur} rotation={[0, Math.PI * 0.25, 0]} castShadow />
            <mesh geometry={geos.earOuter} material={mats.earTip} position={[0, 0.026, 0]} scale={0.45} />
            <mesh geometry={geos.earInner} material={mats.pink} position={[0, -0.004, 0.012]} />
          </group>
          <group ref={rightEarRef} position={[0.054, 0.072, 0.005]} rotation={[0.14, 0.25, -0.32]}>
            <mesh geometry={geos.earOuter} material={mats.fur} rotation={[0, Math.PI * 0.25, 0]} castShadow />
            <mesh geometry={geos.earOuter} material={mats.earTip} position={[0, 0.026, 0]} scale={0.45} />
            <mesh geometry={geos.earInner} material={mats.pink} position={[0, -0.004, 0.012]} />
          </group>

          {/* Expressive almond eyes + dynamic slit pupils */}
          <group ref={eyeLeftRef} position={[-0.034, 0.012, 0.072]} rotation={[0, -0.22, 0.08]}>
            <mesh geometry={geos.eyeSclera} material={mats.eyeIris} scale={[1.05, 0.9, 0.72]} />
            <mesh ref={pupilLeftRef} geometry={geos.pupil} material={mats.pupilMat} position={[0, 0, 0.007]} />
          </group>
          <group ref={eyeRightRef} position={[0.034, 0.012, 0.072]} rotation={[0, 0.22, -0.08]}>
            <mesh geometry={geos.eyeSclera} material={mats.eyeIris} scale={[1.05, 0.9, 0.72]} />
            <mesh ref={pupilRightRef} geometry={geos.pupil} material={mats.pupilMat} position={[0, 0, 0.007]} />
          </group>

          {/* Delicate tapered whiskers */}
          {[-1, 1].map((side) =>
            [-0.14, 0, 0.14].map((tilt, wi) => (
              <mesh
                key={`${side}-${wi}`}
                geometry={geos.whisker}
                material={mats.whiskerMat}
                position={[side * 0.055, -0.02 + wi * 0.007, 0.068]}
                rotation={[0.08, 0, Math.PI / 2 + side * (-0.18 + tilt)]}
              />
            ))
          )}
        </group>

        {/* 4 Jointed Legs */}
        {legOffsets.map((leg, i) => (
          <group
            key={i}
            ref={(el) => {
              legUpperRefs.current[i] = el;
            }}
            position={leg.pos}
          >
            <mesh geometry={geos.limbUpper} material={mats.fur} position={[0, -0.048, 0]} castShadow />
            <group
              ref={(el) => {
                legLowerRefs.current[i] = el;
              }}
              position={[0, -0.095, 0]}
            >
              <mesh
                geometry={geos.limbLower}
                material={leg.creamLower ? mats.creamFur : mats.fur}
                position={[0, -0.045, 0]}
                castShadow
              />
              <mesh
                geometry={geos.paw}
                material={mats.creamFur}
                position={[0, -0.088, 0.01]}
                scale={[1.05, 0.72, 1.25]}
                castShadow
              />
            </group>
          </group>
        ))}

        {/* 5-Segment Articulated Tail */}
        <group
          ref={(el) => {
            tailSegRefs.current[0] = el;
          }}
          position={[0, 0.025, -0.185]}
          rotation={[-0.35, 0, 0]}
        >
          <mesh geometry={geos.tailSeg} material={mats.fur} position={[0, 0.032, -0.015]} rotation={[-0.3, 0, 0]} castShadow />
          <group
            ref={(el) => {
              tailSegRefs.current[1] = el;
            }}
            position={[0, 0.064, -0.026]}
          >
            <mesh geometry={geos.tailSeg} material={mats.fur} position={[0, 0.032, -0.01]} scale={0.92} castShadow />
            <group
              ref={(el) => {
                tailSegRefs.current[2] = el;
              }}
              position={[0, 0.064, -0.018]}
            >
              <mesh geometry={geos.tailSeg} material={mats.earTip} position={[0, 0.03, 0]} scale={0.84} castShadow />
              <group
                ref={(el) => {
                  tailSegRefs.current[3] = el;
                }}
                position={[0, 0.058, 0]}
              >
                <mesh geometry={geos.tailSeg} material={mats.fur} position={[0, 0.028, 0.006]} scale={0.76} castShadow />
                <group
                  ref={(el) => {
                    tailSegRefs.current[4] = el;
                  }}
                  position={[0, 0.054, 0.01]}
                >
                  <mesh geometry={geos.tailSeg} material={mats.creamFur} position={[0, 0.024, 0.008]} scale={0.68} castShadow />
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
