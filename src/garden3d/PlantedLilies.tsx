import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { SavedPlantedLily } from '../utils/storage';

import { getTerrainHeight } from './terrainHeight';
import {
  MAX_PLANTED_POOL,
  type LilyPlacement,
} from './gardenLayout';
import type { WindSystem } from './WindSystem';
import type { InterpolatedLightState } from './types';

export { MAX_PLANTED_POOL };
export type { LilyPlacement };

export const PLANTED_COLOR_PALETTE = [
  new THREE.Color('#ffffff'), // Pure snow white
  new THREE.Color('#fff7e2'), // Warm ivory cream
  new THREE.Color('#fbe2ea'), // Delicate blush pink
  new THREE.Color('#f1f7df'), // Soft chartreuse throat cream
];

export interface PlantedRuntimeSlot {
  id: string;
  x: number;
  z: number;
  groundY: number;
  rotation: number;
  tiltX: number;
  scale: number;
  stemHeight: number;
  lean: number;
  hueTint: number;
  petalCount: 6 | 7;
  openGoal: boolean;
  bloomProgress: number; // 0.06..1.0
  ageSec: number; // 0..7.5s full growth
  regrowSpeed: number; // 1.0 fresh bulb, 2.2 quick saved regrow
  sway: number;
  swayVel: number;
  lastToggleTs: number;
}

interface SoilPuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  scale: number;
}

function buildCurvedTepalGeo(): THREE.BufferGeometry {
  const V_STEPS = 18;
  const U_STEPS = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const len = 0.31;
  const maxHalfW = 0.088;

  for (let v = 0; v <= V_STEPS; v++) {
    const t = v / V_STEPS;
    const yBase = t * len;
    const env = Math.sin(Math.pow(t, 0.68) * Math.PI);
    const halfW = maxHalfW * (0.14 + 0.86 * env) * (1 - Math.pow(t, 3.0) * 0.2);
    const archOut = Math.pow(t, 1.38) * 0.13;
    const recurveBack = Math.max(0, t - 0.68) * Math.max(0, t - 0.68) * 0.36;

    for (let uIdx = 0; uIdx <= U_STEPS; uIdx++) {
      const u = (uIdx / U_STEPS) * 2 - 1;
      const x = u * halfW;
      const midrib = Math.exp(-u * u * 10) * -0.014 * Math.sin(t * Math.PI);
      const cup = Math.pow(Math.abs(u), 1.6) * 0.015 * Math.sin(t * Math.PI);
      positions.push(x, yBase - recurveBack * 0.42, archOut + recurveBack + midrib + cup);
      uvs.push(u * 0.5 + 0.5, 1 - t);
    }
  }

  const stride = U_STEPS + 1;
  for (let v = 0; v < V_STEPS; v++) {
    for (let uIdx = 0; uIdx < U_STEPS; uIdx++) {
      const a = v * stride + uIdx;
      const b = a + 1;
      const c = (v + 1) * stride + uIdx;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function buildStemLeafGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.044, 0.24, 1, 5);
  g.translate(0, 0.12, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 0.24;
    const env = Math.sin(Math.pow(t, 0.7) * Math.PI);
    pos.setX(i, pos.getX(i) * env);
    pos.setZ(i, Math.pow(t, 1.8) * 0.07);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

interface PlantedLiliesProps {
  wind: WindSystem;
  uNightFactor: { value: number };
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  savedLilies: SavedPlantedLily[];
  puffSignalRef: React.MutableRefObject<{ pending: boolean; x: number; z: number }>;
  plantedHeadsRef: React.MutableRefObject<Array<{ active: boolean; pos: THREE.Vector3; bloom: number }>>;
  paused: boolean;
  onToggleOpen: (id: string, nextOpen: boolean) => void;
  onBloomUnlock: (numericHash: number) => void;
}

export function PlantedLilies({
  wind,
  uNightFactor,
  lightStateRef: _lightStateRef,
  savedLilies,
  puffSignalRef,
  plantedHeadsRef,
  paused,
  onToggleOpen,
  onBloomUnlock,
}: PlantedLiliesProps) {
  const { gl } = useThree();

  const moundMeshRef = useRef<THREE.InstancedMesh>(null!);
  const stemMeshRef = useRef<THREE.InstancedMesh>(null!);
  const leafMeshRef = useRef<THREE.InstancedMesh>(null!);
  const budMeshRef = useRef<THREE.InstancedMesh>(null!);
  const outerTepalRef = useRef<THREE.InstancedMesh>(null!);
  const innerTepalRef = useRef<THREE.InstancedMesh>(null!);
  const stamenRef = useRef<THREE.InstancedMesh>(null!);
  const puffMeshRef = useRef<THREE.InstancedMesh>(null!);
  const hitMeshRef = useRef<THREE.InstancedMesh>(null!);

  const slotsRef = useRef<PlantedRuntimeSlot[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const headObj = useMemo(() => new THREE.Object3D(), []);
  const petalObj = useMemo(() => new THREE.Object3D(), []);
  const scratchHeadPos = useMemo(() => new THREE.Vector3(), []);

  const soilPuffs = useMemo<SoilPuff[]>(
    () =>
      Array.from({ length: 36 }, () => ({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        scale: 1,
      })),
    []
  );
  const puffCursorRef = useRef(0);

  const geos = useMemo(() => {
    const mound = new THREE.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const stem = new THREE.CylinderGeometry(0.01, 0.014, 1, 6, 4);
    stem.translate(0, 0.5, 0);
    const leaf = buildStemLeafGeo();
    const bud = new THREE.ConeGeometry(0.042, 0.22, 8);
    bud.translate(0, 0.11, 0);
    const tepal = buildCurvedTepalGeo();
    const stamen = new THREE.SphereGeometry(0.016, 6, 5);
    stamen.scale(1.4, 0.7, 0.9);
    const puff = new THREE.DodecahedronGeometry(0.018, 0);
    const hit = new THREE.SphereGeometry(0.24, 8, 6);
    return { mound, stem, leaf, bud, tepal, stamen, puff, hit };
  }, []);

  const petalTex = useMemo(() => {
    const loader = new THREE.TextureLoader();
    const albedo = loader.load('/assets/textures/lily/petal_albedo.png');
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    return albedo;
  }, [gl]);

  const mats = useMemo(() => {
    const mound = new THREE.MeshStandardMaterial({ color: '#3b291a', roughness: 0.96 });
    const stem = new THREE.MeshStandardMaterial({ color: '#3b6125', roughness: 0.68 });
    const leaf = new THREE.MeshStandardMaterial({
      color: '#365c23',
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const bud = new THREE.MeshStandardMaterial({
      map: petalTex,
      color: '#dce5c2',
      roughness: 0.44,
    });
    const stamen = new THREE.MeshStandardMaterial({ color: '#c47228', roughness: 0.6 });
    const puff = new THREE.MeshStandardMaterial({ color: '#3f2b1c', roughness: 0.95 });
    const hit = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    const petal = new THREE.MeshPhysicalMaterial({
      map: petalTex,
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0,
      sheen: 0.5,
      sheenColor: new THREE.Color('#fff7df'),
      emissive: new THREE.Color('#352c18'),
      emissiveIntensity: 0.14,
      side: THREE.DoubleSide,
    });
    petal.customProgramCacheKey = () => 'hortus-planted-petal-v1';
    petal.onBeforeCompile = (shader) => {
      shader.uniforms.uNightFactor = uNightFactor;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform float uNightFactor;\n`
        )
        .replace(
          '#include <dithering_fragment>',
          `
          vec3 n = normalize(vNormal);
          vec3 v = normalize(vViewPosition);
          float rim = pow(1.0 - abs(dot(n, v)), 1.8);
          vec3 dayRim = vec3(0.22, 0.20, 0.11) * rim * 0.85;
          vec3 moonRim = vec3(0.22, 0.28, 0.36) * (rim * 1.15 + 0.22);
          gl_FragColor.rgb += mix(dayRim, moonRim, clamp(uNightFactor, 0.0, 1.0));
          #include <dithering_fragment>
          `
        );
    };

    return { mound, stem, leaf, bud, stamen, puff, hit, petal };
  }, [petalTex, uNightFactor]);

  // Reconcile persisted/React list into pooled runtime slots without breaking running animations
  useEffect(() => {
    const existingById = new Map<string, PlantedRuntimeSlot>();
    for (const sl of slotsRef.current) {
      existingById.set(sl.id, sl);
    }

    const nextSlots: PlantedRuntimeSlot[] = [];
    for (let i = 0; i < Math.min(MAX_PLANTED_POOL, savedLilies.length); i++) {
      const s = savedLilies[i];
      const prev = existingById.get(s.id);
      if (prev) {
        prev.openGoal = s.open;
        nextSlots.push(prev);
      } else {
        // Freshly planted during session starts at age 0; restored on boot quick-regrows from sprout (2.4s)
        const isInitialBoot = slotsRef.current.length === 0 && performance.now() < 12000;
        nextSlots.push({
          id: s.id,
          x: s.x,
          z: s.z,
          groundY: getTerrainHeight(s.x, s.z) - 0.02,
          rotation: s.rotation,
          tiltX: s.tiltX,
          scale: s.scale,
          stemHeight: s.stemHeight,
          lean: s.lean,
          hueTint: s.hueTint,
          petalCount: s.petalCount,
          openGoal: s.open,
          bloomProgress: s.open ? 0.08 : 0.06,
          ageSec: isInitialBoot ? 2.8 : 0.0,
          regrowSpeed: isInitialBoot ? 2.1 : 1.0,
          sway: 0,
          swayVel: 0,
          lastToggleTs: 0,
        });
      }
    }
    slotsRef.current = nextSlots;

    // Update petal instance colors once per change
    if (outerTepalRef.current && innerTepalRef.current) {
      for (let i = 0; i < MAX_PLANTED_POOL; i++) {
        const col =
          i < nextSlots.length
            ? PLANTED_COLOR_PALETTE[nextSlots[i].hueTint % PLANTED_COLOR_PALETTE.length]
            : PLANTED_COLOR_PALETTE[0];
        for (let o = 0; o < 3; o++) {
          outerTepalRef.current.setColorAt(i * 3 + o, col);
        }
        for (let k = 0; k < 4; k++) {
          innerTepalRef.current.setColorAt(i * 4 + k, col);
        }
      }
      if (outerTepalRef.current.instanceColor) outerTepalRef.current.instanceColor.needsUpdate = true;
      if (innerTepalRef.current.instanceColor) innerTepalRef.current.instanceColor.needsUpdate = true;
    }
  }, [savedLilies]);

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      petalTex.dispose();
    };
  }, [geos, mats, petalTex]);

  const handleHitClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId !== 'number') return;
    const slot = slotsRef.current[e.instanceId];
    if (!slot || slot.ageSec < 4.5) return;
    const now = performance.now();
    if (now - slot.lastToggleTs < 140) return;
    slot.lastToggleTs = now;
    const nextOpen = !slot.openGoal;
    slot.openGoal = nextOpen;
    onToggleOpen(slot.id, nextOpen);
    if (nextOpen) {
      onBloomUnlock(100 + e.instanceId);
    }
  };

  useFrame((_, dt) => {
    const safeDt = Math.min(dt, 0.05);

    // Spawn soil particle puff when newly planted
    if (puffSignalRef.current.pending) {
      puffSignalRef.current.pending = false;
      const px = puffSignalRef.current.x;
      const pz = puffSignalRef.current.z;
      const py = getTerrainHeight(px, pz) + 0.03;
      for (let i = 0; i < 12; i++) {
        const pf = soilPuffs[puffCursorRef.current];
        puffCursorRef.current = (puffCursorRef.current + 1) % soilPuffs.length;
        const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        const spd = 0.25 + Math.random() * 0.4;
        pf.active = true;
        pf.life = 0;
        pf.scale = 0.7 + Math.random() * 0.7;
        pf.pos.set(px + Math.cos(ang) * 0.04, py, pz + Math.sin(ang) * 0.04);
        pf.vel.set(Math.cos(ang) * spd, 0.55 + Math.random() * 0.45, Math.sin(ang) * spd);
      }
    }

    const slots = slotsRef.current;
    const moundM = moundMeshRef.current;
    const stemM = stemMeshRef.current;
    const leafM = leafMeshRef.current;
    const budM = budMeshRef.current;
    const outerM = outerTepalRef.current;
    const innerM = innerTepalRef.current;
    const stamenM = stamenRef.current;
    const hitM = hitMeshRef.current;

    let leafIdx = 0;
    let budIdx = 0;
    let outerIdx = 0;
    let innerIdx = 0;
    let stamenIdx = 0;

    for (let i = 0; i < MAX_PLANTED_POOL; i++) {
      if (i < slots.length) {
        const s = slots[i];
        if (!paused) {
          if (s.ageSec < 7.2) {
            s.ageSec = Math.min(7.2, s.ageSec + safeDt * s.regrowSpeed);
          }
          const windDisp = wind.sample(s.x);
          const targetSway = windDisp * 0.095;
          const spring = (targetSway - s.sway) * 10.5 - s.swayVel * 3.2;
          s.swayVel += spring * safeDt;
          s.sway += s.swayVel * safeDt;

          // Mature lilies animate bloom smoothly toward openGoal; growing lilies bloom starting at 5.2s
          const growthBloomAllowed = THREE.MathUtils.clamp((s.ageSec - 5.2) / 1.8, 0, 1);
          const goalB = s.openGoal ? growthBloomAllowed : 0.06;
          s.bloomProgress += (goalB - s.bloomProgress) * (1 - Math.exp(-safeDt * 2.1));
        }

        // Growth fractions across 0..7.2s
        const stemGrow = THREE.MathUtils.clamp((s.ageSec - 0.35) / 2.6, 0.02, 1);
        const hNow = s.stemHeight * stemGrow * s.scale;
        const leanX = s.lean * stemGrow * s.scale;

        // Expose to Butterfly / Cat refs
        if (plantedHeadsRef.current[i]) {
          plantedHeadsRef.current[i].active = s.ageSec >= 5.0;
          plantedHeadsRef.current[i].bloom = s.bloomProgress;
          scratchHeadPos.set(s.x + leanX, s.groundY + hNow, s.z);
          plantedHeadsRef.current[i].pos.copy(scratchHeadPos);
        }

        // 1. Soil Mound
        const moundScale = THREE.MathUtils.clamp(s.ageSec * 2.5, 0.3, 1.0) * s.scale;
        dummy.position.set(s.x, s.groundY + 0.015, s.z);
        dummy.rotation.set(0, s.rotation, 0);
        dummy.scale.set(moundScale, moundScale * 0.65, moundScale);
        dummy.updateMatrix();
        if (moundM) moundM.setMatrixAt(i, dummy.matrix);

        // 2. Growing & Swaying Stem
        dummy.position.set(s.x, s.groundY + 0.01, s.z);
        dummy.rotation.set(s.sway * 0.25, s.rotation, s.sway - leanX * 0.12);
        dummy.scale.set(s.scale, Math.max(0.01, hNow), s.scale);
        dummy.updateMatrix();
        if (stemM) stemM.setMatrixAt(i, dummy.matrix);

        // 3. 4 Sequentially Unfurling Leaves
        for (let l = 0; l < 4; l++) {
          const leafDelay = 1.4 + l * 0.45;
          const lfScale = THREE.MathUtils.clamp((s.ageSec - leafDelay) / 0.9, 0.001, 1.0) * s.scale;
          const fracY = 0.22 + l * 0.18;
          dummy.position.set(
            s.x + s.sway * fracY * 0.2,
            s.groundY + hNow * fracY,
            s.z
          );
          dummy.rotation.set(0.95, s.rotation + l * 1.65, s.sway * 0.4);
          dummy.scale.setScalar(lfScale > 0.02 ? lfScale : 0.0001);
          dummy.updateMatrix();
          if (leafM) leafM.setMatrixAt(leafIdx++, dummy.matrix);
        }

        // Head Transform (Tip of stem)
        headObj.position.set(
          s.x + Math.sin(s.sway) * hNow * 0.35 + leanX * 0.25,
          s.groundY + hNow,
          s.z
        );
        headObj.rotation.set(s.tiltX, s.rotation, s.sway * 0.5);
        headObj.scale.setScalar(s.scale);
        headObj.updateMatrixWorld();

        // Hit proxy centered at flower head
        if (hitM) {
          dummy.position.copy(headObj.position);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(s.ageSec >= 4.5 ? s.scale : 0.0001);
          dummy.updateMatrix();
          hitM.setMatrixAt(i, dummy.matrix);
        }

        // 4. Bud swelling (3.6s .. 5.5s, fading away as flower opens)
        const budAppear = THREE.MathUtils.clamp((s.ageSec - 3.6) / 1.2, 0, 1);
        const spread = Math.max(0, (s.bloomProgress - 0.16) / 0.84);
        const budOpenShrink = THREE.MathUtils.clamp(1 - spread * 2.2, 0, 1);
        const budVis = budAppear * budOpenShrink;
        if (budM) {
          petalObj.position.set(0, 0, 0);
          petalObj.rotation.set(0, 0, 0);
          petalObj.scale.setScalar(budVis > 0.02 ? budVis : 0.0001);
          petalObj.updateMatrix();
          dummy.matrix.multiplyMatrices(headObj.matrixWorld, petalObj.matrix);
          budM.setMatrixAt(budIdx++, dummy.matrix);
        }

        // 5. Outer 3 Tepals + Inner 3-4 Tepals
        const easedSpread = 1 - Math.pow(1 - spread, 2.0);
        const petalScale = THREE.MathUtils.clamp((s.bloomProgress - 0.1) / 0.28, 0.0001, 1);
        const outerCount = 3;
        const innerCount = s.petalCount === 7 ? 4 : 3;

        if (outerM) {
          for (let o = 0; o < 3; o++) {
            const angY = (o * Math.PI * 2) / outerCount;
            const rotX = THREE.MathUtils.lerp(0.06, 1.18, THREE.MathUtils.clamp(easedSpread * 1.15 - o * 0.05, 0, 1));
            petalObj.position.set(0, 0, 0);
            petalObj.rotation.set(rotX, angY, 0, 'YXZ');
            petalObj.scale.setScalar(s.ageSec >= 4.6 ? petalScale : 0.0001);
            petalObj.updateMatrix();
            dummy.matrix.multiplyMatrices(headObj.matrixWorld, petalObj.matrix);
            outerM.setMatrixAt(outerIdx++, dummy.matrix);
          }
        }

        if (innerM) {
          for (let k = 0; k < 4; k++) {
            const visibleSlot = k < innerCount && s.ageSec >= 4.6;
            const angY = (k * Math.PI * 2) / innerCount + Math.PI / innerCount;
            const rotX = THREE.MathUtils.lerp(0.03, 1.04, THREE.MathUtils.clamp(easedSpread * 1.06 - k * 0.05, 0, 1));
            petalObj.position.set(0, 0, 0);
            petalObj.rotation.set(rotX, angY, 0, 'YXZ');
            petalObj.scale.setScalar(visibleSlot ? petalScale : 0.0001);
            petalObj.updateMatrix();
            dummy.matrix.multiplyMatrices(headObj.matrixWorld, petalObj.matrix);
            innerM.setMatrixAt(innerIdx++, dummy.matrix);
          }
        }

        if (stamenM) {
          const stScale = spread > 0.22 && s.ageSec >= 4.6 ? THREE.MathUtils.clamp((spread - 0.22) / 0.78, 0.001, 1) : 0.0001;
          petalObj.position.set(0, 0.14, 0.02);
          petalObj.rotation.set(0.2, 0, 0);
          petalObj.scale.setScalar(stScale);
          petalObj.updateMatrix();
          dummy.matrix.multiplyMatrices(headObj.matrixWorld, petalObj.matrix);
          stamenM.setMatrixAt(stamenIdx++, dummy.matrix);
        }
      } else {
        if (plantedHeadsRef.current[i]) {
          plantedHeadsRef.current[i].active = false;
        }
      }
    }

    if (moundM) {
      moundM.count = slots.length;
      if (slots.length > 0) moundM.instanceMatrix.needsUpdate = true;
    }
    if (stemM) {
      stemM.count = slots.length;
      if (slots.length > 0) stemM.instanceMatrix.needsUpdate = true;
    }
    if (leafM) {
      leafM.count = leafIdx;
      if (leafIdx > 0) leafM.instanceMatrix.needsUpdate = true;
    }
    if (budM) {
      budM.count = budIdx;
      if (budIdx > 0) budM.instanceMatrix.needsUpdate = true;
    }
    if (outerM) {
      outerM.count = outerIdx;
      if (outerIdx > 0) outerM.instanceMatrix.needsUpdate = true;
    }
    if (innerM) {
      innerM.count = innerIdx;
      if (innerIdx > 0) innerM.instanceMatrix.needsUpdate = true;
    }
    if (stamenM) {
      stamenM.count = stamenIdx;
      if (stamenIdx > 0) stamenM.instanceMatrix.needsUpdate = true;
    }
    if (hitM) {
      hitM.count = slots.length;
      if (slots.length > 0) hitM.instanceMatrix.needsUpdate = true;
    }

    // Update Soil Puff Particles
    const puffM = puffMeshRef.current;
    if (puffM) {
      let puffVis = 0;
      for (let i = 0; i < soilPuffs.length; i++) {
        const pf = soilPuffs[i];
        if (!pf.active) continue;
        if (!paused) {
          pf.life += safeDt;
          pf.vel.y -= 3.6 * safeDt;
          pf.pos.addScaledVector(pf.vel, safeDt);
          const gy = getTerrainHeight(pf.pos.x, pf.pos.z) + 0.01;
          if (pf.pos.y <= gy || pf.life > 1.1) {
            pf.active = false;
            continue;
          }
        }
        dummy.position.copy(pf.pos);
        dummy.rotation.set(pf.life * 4, pf.life * 2, 0);
        dummy.scale.setScalar(pf.scale * (1 - pf.life / 1.1));
        dummy.updateMatrix();
        puffM.setMatrixAt(puffVis++, dummy.matrix);
      }
      puffM.count = puffVis;
      if (puffVis > 0) puffM.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={moundMeshRef} args={[geos.mound, mats.mound, MAX_PLANTED_POOL]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={stemMeshRef} args={[geos.stem, mats.stem, MAX_PLANTED_POOL]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={leafMeshRef} args={[geos.leaf, mats.leaf, MAX_PLANTED_POOL * 4]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={budMeshRef} args={[geos.bud, mats.bud, MAX_PLANTED_POOL]} castShadow receiveShadow frustumCulled={false} />
      <instancedMesh ref={outerTepalRef} args={[geos.tepal, mats.petal, MAX_PLANTED_POOL * 3]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={innerTepalRef} args={[geos.tepal, mats.petal, MAX_PLANTED_POOL * 4]} receiveShadow frustumCulled={false} />
      <instancedMesh ref={stamenRef} args={[geos.stamen, mats.stamen, MAX_PLANTED_POOL]} frustumCulled={false} />
      <instancedMesh ref={puffMeshRef} args={[geos.puff, mats.puff, 36]} frustumCulled={false} />
      <instancedMesh
        ref={hitMeshRef}
        args={[geos.hit, mats.hit, MAX_PLANTED_POOL]}
        frustumCulled={false}
        onClick={handleHitClick}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      />
    </>
  );
}
