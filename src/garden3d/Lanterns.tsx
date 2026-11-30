import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { SavedLantern } from '../utils/storage';
import { getTerrainHeight } from './terrainHeight';
import { MAX_LANTERN_POOL } from './gardenLayout';
import { markEventConsumed } from './InputIntents';
import type { WindSystem } from './WindSystem';
import type { InterpolatedLightState } from './types';

export interface LitLanternTarget {
  active: boolean;
  pos: THREE.Vector3;
  glow: number;
}

interface LanternRuntime {
  id: string;
  x: number;
  y: number;
  z: number;
  lit: boolean;
  glow: number; // smoothed 0..1 ignition level
  popScale: number; // placement spring pop-in
  seed: number;
}

function makeGlowPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 200, 105, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 165, 65, 0.48)');
  grad.addColorStop(0.68, 'rgba(240, 120, 35, 0.14)');
  grad.addColorStop(1, 'rgba(240, 110, 25, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface LanternsProps {
  wind: WindSystem;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  lanterns: SavedLantern[];
  maxLanternLights: number;
  litLanternsRef: React.MutableRefObject<LitLanternTarget[]>;
  paused: boolean;
  onToggleLanternLit: (id: string) => void;
}

export function Lanterns({
  wind,
  lightStateRef,
  lanterns,
  maxLanternLights,
  litLanternsRef,
  paused,
  onToggleLanternLit,
}: LanternsProps) {
  const { camera } = useThree();

  const frameMeshRef = useRef<THREE.InstancedMesh>(null!);
  const roofMeshRef = useRef<THREE.InstancedMesh>(null!);
  const glassMeshRef = useRef<THREE.InstancedMesh>(null!);
  const flameMeshRef = useRef<THREE.InstancedMesh>(null!);
  const poolMeshRef = useRef<THREE.InstancedMesh>(null!);
  const haloMeshRef = useRef<THREE.InstancedMesh>(null!);
  const hitMeshRef = useRef<THREE.InstancedMesh>(null!);

  // Two permanent wind-swaying hanging lanterns (branch + path post)
  const branchHangingRef = useRef<THREE.Group>(null!);
  const postHangingRef = useRef<THREE.Group>(null!);
  const branchFlameMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const postFlameMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  // Strictly pooled 3 real PointLights (2 on low/medium, 3 on high/ultra)
  const pooledLightRefs = useRef<Array<THREE.PointLight | null>>([null, null, null]);
  const lightSmoothPos = useMemo(
    () => [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    []
  );
  const lightSmoothInt = useRef([0, 0, 0]);

  const runtimesRef = useRef<LanternRuntime[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const elapsedRef = useRef(0);

  // Pre-allocated scratch list for nearest-light sorting (zero GC allocations per frame)
  const candidatesRef = useRef<
    Array<{ x: number; y: number; z: number; distSq: number; intensity: number }>
  >(
    Array.from({ length: MAX_LANTERN_POOL + 2 }, () => ({
      x: 0,
      y: 0,
      z: 0,
      distSq: 99999,
      intensity: 0,
    }))
  );

  const glowTex = useMemo(() => makeGlowPoolTexture(), []);

  const geos = useMemo(() => {
    const frame = new THREE.CylinderGeometry(0.068, 0.082, 0.24, 6);
    frame.translate(0, 0.12, 0);
    const roof = new THREE.ConeGeometry(0.098, 0.085, 6);
    roof.translate(0, 0.28, 0);
    const glass = new THREE.CylinderGeometry(0.056, 0.056, 0.16, 6);
    glass.translate(0, 0.13, 0);
    const flame = new THREE.ConeGeometry(0.02, 0.055, 6);
    flame.translate(0, 0.12, 0);
    const pool = new THREE.PlaneGeometry(2.1, 2.1);
    pool.rotateX(-Math.PI / 2);
    const halo = new THREE.PlaneGeometry(0.45, 0.45);
    const hit = new THREE.SphereGeometry(0.2, 8, 6);
    hit.translate(0, 0.14, 0);
    const post = new THREE.CylinderGeometry(0.032, 0.042, 1.35, 8);
    post.translate(0, 0.675, 0);
    const arm = new THREE.CylinderGeometry(0.018, 0.02, 0.36, 6);
    arm.rotateZ(Math.PI / 2);
    const chain = new THREE.CylinderGeometry(0.005, 0.005, 0.24, 5);
    return { frame, roof, glass, flame, pool, halo, hit, post, arm, chain };
  }, []);

  const mats = useMemo(() => {
    const iron = new THREE.MeshStandardMaterial({
      color: '#232829',
      roughness: 0.55,
      metalness: 0.65,
    });
    const timber = new THREE.MeshStandardMaterial({ color: '#4f3a27', roughness: 0.88 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#f5ebd1',
      emissive: '#f5a844',
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0.52,
      roughness: 0.15,
    });
    const flame = new THREE.MeshBasicMaterial({ color: '#ffd884' });
    const pool = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const hit = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    return { iron, timber, glass, flame, pool, halo, hit };
  }, [glowTex]);

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      glowTex.dispose();
    };
  }, [geos, mats, glowTex]);

  // Sync persisted lantern state cleanly into mutable runtime pool
  useEffect(() => {
    const prevMap = new Map<string, LanternRuntime>();
    for (const rt of runtimesRef.current) prevMap.set(rt.id, rt);

    const nextList: LanternRuntime[] = [];
    for (let i = 0; i < Math.min(MAX_LANTERN_POOL, lanterns.length); i++) {
      const l = lanterns[i];
      const existing = prevMap.get(l.id);
      if (existing) {
        existing.lit = l.lit;
        nextList.push(existing);
      } else {
        let seedHash = 17;
        for (let c = 0; c < l.id.length; c++) seedHash += l.id.charCodeAt(c) * (c + 1);
        nextList.push({
          id: l.id,
          x: l.x,
          y: getTerrainHeight(l.x, l.z) - 0.01,
          z: l.z,
          lit: l.lit,
          glow: l.lit ? 0.15 : 0,
          popScale: 0.15,
          seed: seedHash * 0.37,
        });
      }
    }
    runtimesRef.current = nextList;
  }, [lanterns]);

  const branchAnchor = useMemo(() => ({ x: -1.35, y: 1.88, z: -2.22 }), []);
  const postPos = useMemo(
    () => ({ x: 2.52, y: getTerrainHeight(2.52, -2.15) - 0.03, z: -2.15 }),
    []
  );

  const handleClickPlaced = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId !== 'number') return;
    const rt = runtimesRef.current[e.instanceId];
    if (!rt) return;
    onToggleLanternLit(rt.id);
  };

  useFrame((_, dt) => {
    const safeDt = Math.min(dt, 0.05);
    if (!paused) elapsedRef.current += safeDt;
    const t = elapsedRef.current;

    const nightFactor = lightStateRef.current.nightFactor;
    const duskActive = THREE.MathUtils.clamp(nightFactor * 1.45, 0, 1);

    // Subtle glass shimmer at dusk/night vs quiet brass-glass look by day
    mats.glass.emissiveIntensity = 0.08 + duskActive * 0.95;
    mats.pool.opacity = 0.08 + duskActive * 0.62;
    mats.halo.opacity = 0.1 + duskActive * 0.72;

    const list = runtimesRef.current;
    const frameM = frameMeshRef.current;
    const roofM = roofMeshRef.current;
    const glassM = glassMeshRef.current;
    const flameM = flameMeshRef.current;
    const poolM = poolMeshRef.current;
    const haloM = haloMeshRef.current;
    const hitM = hitMeshRef.current;

    let litCount = 0;

    for (let i = 0; i < MAX_LANTERN_POOL; i++) {
      if (i < list.length) {
        const rt = list[i];
        const flicker =
          0.86 + 0.14 * Math.sin(t * 7.8 + rt.seed) + 0.08 * Math.cos(t * 13.4 + rt.seed * 1.7);
        const targetGlow = rt.lit ? (0.28 + duskActive * 0.72) : 0;
        rt.glow += (targetGlow - rt.glow) * (1 - Math.exp(-safeDt * 6));
        rt.popScale += (1.0 - rt.popScale) * (1 - Math.exp(-safeDt * 12));

        const activeGlow = rt.glow * flicker;

        dummy.position.set(rt.x, rt.y, rt.z);
        dummy.rotation.set(0, rt.seed, 0);
        dummy.scale.setScalar(rt.popScale);
        dummy.updateMatrix();
        if (frameM) frameM.setMatrixAt(i, dummy.matrix);
        if (roofM) roofM.setMatrixAt(i, dummy.matrix);
        if (glassM) glassM.setMatrixAt(i, dummy.matrix);
        if (hitM) hitM.setMatrixAt(i, dummy.matrix);

        dummy.scale.set(rt.popScale, rt.popScale * Math.max(0.001, activeGlow * 1.25), rt.popScale);
        dummy.updateMatrix();
        if (flameM) flameM.setMatrixAt(i, dummy.matrix);

        dummy.position.set(rt.x, rt.y + 0.025, rt.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(rt.glow > 0.04 ? (0.45 + 0.85 * duskActive) * rt.glow * flicker : 0.0001);
        dummy.updateMatrix();
        if (poolM) poolM.setMatrixAt(i, dummy.matrix);

        dummy.position.set(rt.x, rt.y + 0.15, rt.z);
        dummy.quaternion.copy(camera.quaternion);
        dummy.scale.setScalar(rt.glow > 0.04 ? (0.35 + 0.85 * duskActive) * rt.glow * flicker : 0.0001);
        dummy.updateMatrix();
        if (haloM) haloM.setMatrixAt(i, dummy.matrix);

        if (litLanternsRef.current[i]) {
          litLanternsRef.current[i].active = rt.lit && duskActive > 0.12;
          litLanternsRef.current[i].pos.set(rt.x, rt.y + 0.24, rt.z);
          litLanternsRef.current[i].glow = activeGlow;
        }

        const cand = candidatesRef.current[litCount++];
        cand.x = rt.x;
        cand.y = rt.y + 0.26;
        cand.z = rt.z;
        cand.distSq = camera.position.distanceToSquared(litLanternsRef.current[i]?.pos ?? dummy.position);
        cand.intensity = rt.lit ? (0.35 + duskActive * 2.15) * rt.glow * flicker : 0;
      } else if (litLanternsRef.current[i]) {
        litLanternsRef.current[i].active = false;
      }
    }

    if (frameM) {
      frameM.count = list.length;
      if (list.length > 0) frameM.instanceMatrix.needsUpdate = true;
    }
    if (roofM) {
      roofM.count = list.length;
      if (list.length > 0) roofM.instanceMatrix.needsUpdate = true;
    }
    if (glassM) {
      glassM.count = list.length;
      if (list.length > 0) glassM.instanceMatrix.needsUpdate = true;
    }
    if (flameM) {
      flameM.count = list.length;
      if (list.length > 0) flameM.instanceMatrix.needsUpdate = true;
    }
    if (poolM) {
      poolM.count = list.length;
      if (list.length > 0) poolM.instanceMatrix.needsUpdate = true;
    }
    if (haloM) {
      haloM.count = list.length;
      if (list.length > 0) haloM.instanceMatrix.needsUpdate = true;
    }
    if (hitM) {
      hitM.count = list.length;
      if (list.length > 0) hitM.instanceMatrix.needsUpdate = true;
    }

    // Wind sway on the 2 permanent hanging lanterns
    const wBranch = wind.sample(branchAnchor.x);
    if (branchHangingRef.current) {
      branchHangingRef.current.rotation.z = Math.sin(t * 1.45) * 0.04 + wBranch * 0.14;
      branchHangingRef.current.rotation.x = Math.cos(t * 1.1) * 0.03;
    }
    const wPost = wind.sample(postPos.x);
    if (postHangingRef.current) {
      postHangingRef.current.rotation.z = Math.sin(t * 1.6 + 0.9) * 0.045 + wPost * 0.14;
      postHangingRef.current.rotation.x = Math.cos(t * 1.3 + 0.4) * 0.025;
    }
    if (branchFlameMatRef.current) {
      branchFlameMatRef.current.emissiveIntensity = 0.25 + duskActive * (1.8 + Math.sin(t * 8.1) * 0.25);
    }
    if (postFlameMatRef.current) {
      postFlameMatRef.current.emissiveIntensity = 0.25 + duskActive * (1.8 + Math.cos(t * 9.3) * 0.25);
    }

    // Include permanent hanging lanterns as dusk/night candidates
    if (litLanternsRef.current[MAX_LANTERN_POOL]) {
      litLanternsRef.current[MAX_LANTERN_POOL].active = duskActive > 0.2;
      litLanternsRef.current[MAX_LANTERN_POOL].pos.set(branchAnchor.x, branchAnchor.y - 0.35, branchAnchor.z);
      litLanternsRef.current[MAX_LANTERN_POOL].glow = duskActive;
    }
    if (litLanternsRef.current[MAX_LANTERN_POOL + 1]) {
      litLanternsRef.current[MAX_LANTERN_POOL + 1].active = duskActive > 0.2;
      litLanternsRef.current[MAX_LANTERN_POOL + 1].pos.set(postPos.x - 0.3, postPos.y + 1.05, postPos.z);
      litLanternsRef.current[MAX_LANTERN_POOL + 1].glow = duskActive;
    }

    if (duskActive > 0.12) {
      const c1 = candidatesRef.current[litCount++];
      c1.x = branchAnchor.x;
      c1.y = branchAnchor.y - 0.35;
      c1.z = branchAnchor.z;
      c1.distSq = camera.position.distanceToSquared(litLanternsRef.current[MAX_LANTERN_POOL].pos);
      c1.intensity = duskActive * 1.95;

      const c2 = candidatesRef.current[litCount++];
      c2.x = postPos.x - 0.3;
      c2.y = postPos.y + 1.05;
      c2.z = postPos.z;
      c2.distSq = camera.position.distanceToSquared(litLanternsRef.current[MAX_LANTERN_POOL + 1].pos);
      c2.intensity = duskActive * 2.1;
    }

    // Simple in-place selection sort on tiny list (<=10 entries) for top maxLanternLights nearest to camera
    for (let i = 0; i < Math.min(maxLanternLights, litCount); i++) {
      let best = i;
      for (let j = i + 1; j < litCount; j++) {
        if (candidatesRef.current[j].intensity > 0.02 &&
            (candidatesRef.current[best].intensity <= 0.02 ||
             candidatesRef.current[j].distSq < candidatesRef.current[best].distSq)) {
          best = j;
        }
      }
      if (best !== i) {
        const tmp = candidatesRef.current[i];
        candidatesRef.current[i] = candidatesRef.current[best];
        candidatesRef.current[best] = tmp;
      }
    }

    // Assign pooled PointLights smoothly without pops
    for (let pIdx = 0; pIdx < 3; pIdx++) {
      const pl = pooledLightRefs.current[pIdx];
      if (!pl) continue;
      if (pIdx < maxLanternLights && pIdx < litCount && candidatesRef.current[pIdx].intensity > 0.02) {
        const tgt = candidatesRef.current[pIdx];
        if (lightSmoothInt.current[pIdx] < 0.02) {
          lightSmoothPos[pIdx].set(tgt.x, tgt.y, tgt.z);
        } else {
          lightSmoothPos[pIdx].x += (tgt.x - lightSmoothPos[pIdx].x) * 0.14;
          lightSmoothPos[pIdx].y += (tgt.y - lightSmoothPos[pIdx].y) * 0.14;
          lightSmoothPos[pIdx].z += (tgt.z - lightSmoothPos[pIdx].z) * 0.14;
        }
        lightSmoothInt.current[pIdx] += (tgt.intensity - lightSmoothInt.current[pIdx]) * 0.16;
      } else {
        lightSmoothInt.current[pIdx] += (0 - lightSmoothInt.current[pIdx]) * 0.16;
      }
      pl.position.copy(lightSmoothPos[pIdx]);
      pl.intensity = lightSmoothInt.current[pIdx];
    }
  });

  return (
    <>
      {/* Pooled dynamic lights capped cleanly per quality tier */}
      {[0, 1, 2].map((idx) => (
        <pointLight
          key={`pooled-lantern-light-${idx}`}
          ref={(el) => {
            pooledLightRefs.current[idx] = el;
          }}
          color="#ffb155"
          intensity={0}
          distance={4.8}
          decay={1.85}
        />
      ))}

      {/* Instanced placed lanterns */}
      <instancedMesh ref={frameMeshRef} args={[geos.frame, mats.iron, MAX_LANTERN_POOL]} castShadow frustumCulled={false} />
      <instancedMesh ref={roofMeshRef} args={[geos.roof, mats.iron, MAX_LANTERN_POOL]} castShadow frustumCulled={false} />
      <instancedMesh ref={glassMeshRef} args={[geos.glass, mats.glass, MAX_LANTERN_POOL]} frustumCulled={false} />
      <instancedMesh ref={flameMeshRef} args={[geos.flame, mats.flame, MAX_LANTERN_POOL]} frustumCulled={false} />
      <instancedMesh ref={poolMeshRef} args={[geos.pool, mats.pool, MAX_LANTERN_POOL]} frustumCulled={false} />
      <instancedMesh ref={haloMeshRef} args={[geos.halo, mats.halo, MAX_LANTERN_POOL]} frustumCulled={false} />
        <instancedMesh
        ref={hitMeshRef}
        args={[geos.hit, mats.hit, MAX_LANTERN_POOL]}
        frustumCulled={false}
        onPointerUp={(e) => {
          e.stopPropagation();
          markEventConsumed(e.nativeEvent);
        }}
        onClick={handleClickPlaced}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      />

      {/* Permanent Hanging Lantern 1: Suspended beneath overhanging tree branch */}
      <group position={[branchAnchor.x, branchAnchor.y, branchAnchor.z]}>
        <group ref={branchHangingRef}>
          <mesh geometry={geos.chain} material={mats.iron} position={[0, -0.12, 0]} />
          <mesh geometry={geos.roof} material={mats.iron} position={[0, -0.46, 0]} castShadow />
          <mesh geometry={geos.glass} material={mats.glass} position={[0, -0.46, 0]} />
          <mesh position={[0, -0.34, 0]}>
            <coneGeometry args={[0.02, 0.055, 6]} />
            <meshStandardMaterial ref={branchFlameMatRef} color="#ffdf94" emissive="#ffb24c" emissiveIntensity={0.25} />
          </mesh>
        </group>
      </group>

      {/* Permanent Hanging Lantern 2: Timber path post near cottage */}
      <group position={[postPos.x, postPos.y, postPos.z]}>
        <mesh geometry={geos.post} material={mats.timber} castShadow receiveShadow />
        <mesh geometry={geos.arm} material={mats.timber} position={[-0.16, 1.32, 0]} castShadow />
        <group ref={postHangingRef} position={[-0.31, 1.32, 0]}>
          <mesh geometry={geos.chain} material={mats.iron} position={[0, -0.11, 0]} />
          <mesh geometry={geos.roof} material={mats.iron} position={[0, -0.44, 0]} castShadow />
          <mesh geometry={geos.glass} material={mats.glass} position={[0, -0.44, 0]} />
          <mesh position={[0, -0.32, 0]}>
            <coneGeometry args={[0.02, 0.055, 6]} />
            <meshStandardMaterial ref={postFlameMatRef} color="#ffdf94" emissive="#ffb24c" emissiveIntensity={0.25} />
          </mesh>
        </group>
      </group>
    </>
  );
}
