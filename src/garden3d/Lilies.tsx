import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame, useThree } from '@react-three/fiber';
import type { WindSystem } from './WindSystem';
import { getTerrainHeight } from './terrainHeight';
import { getLoadedTslLibrary, isWebGpuRenderer } from './renderer/RendererFactory';
import type { SharedInputChannel } from './InputIntents';
import type { InterpolatedLightState, PointerTelemetry } from './types';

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

export function getLilyHeadWorldPos(spec: LilyPlacement, out: THREE.Vector3): THREE.Vector3 {
  const groundY = getTerrainHeight(spec.x, spec.z) - 0.02;
  return out.set(spec.x + spec.lean, groundY + spec.stemHeight * spec.scale, spec.z);
}

export const LILY_PLACEMENTS: LilyPlacement[] = [
  // Hero foreground-right cluster (varied facing, height, openness, age)
  { id: 0, x: 0.72, z: 0.14, rotation: -0.42, tiltX: 0.62, scale: 1.06, stemHeight: 1.12, initialBloom: 1.0, lean: -0.06 },
  { id: 1, x: 0.42, z: 0.48, rotation: -0.68, tiltX: 0.5, scale: 0.94, stemHeight: 0.84, initialBloom: 0.06, lean: 0.08 }, // tight green-white bud
  { id: 2, x: 1.04, z: -0.16, rotation: -0.26, tiltX: 0.66, scale: 1.0, stemHeight: 1.24, initialBloom: 0.92, lean: -0.04 },
  { id: 3, x: 1.18, z: 0.42, rotation: -0.88, tiltX: 0.56, scale: 0.92, stemHeight: 0.76, initialBloom: 0.36, lean: 0.12 }, // cracking open
  { id: 4, x: 0.54, z: -0.25, rotation: -0.15, tiltX: 0.48, scale: 0.88, stemHeight: 0.96, initialBloom: 0.18, lean: -0.1 }, // swollen bud
  // Midground companion cluster
  { id: 5, x: -0.44, z: -1.12, rotation: -0.12, tiltX: 0.68, scale: 0.92, stemHeight: 0.9, initialBloom: 0.96, lean: 0.05 },
  { id: 6, x: -0.12, z: -1.42, rotation: 0.28, tiltX: 0.52, scale: 0.85, stemHeight: 1.04, initialBloom: 0.08, lean: -0.07 },
  { id: 7, x: 1.68, z: -0.98, rotation: -0.62, tiltX: 0.64, scale: 0.94, stemHeight: 0.95, initialBloom: 0.84, lean: 0.06 },
];

/**
 * High-subdivision Oriental lily tepal (28 x 7 vertices) with central midrib ridge,
 * lengthwise cup curl, gently ruffled edges, and backward-recurved tapered tip.
 */
function buildTepalGeo(isInner: boolean): THREE.BufferGeometry {
  const V_STEPS = 28;
  const U_STEPS = 6; // across width (-1 .. +1)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const length = isInner ? 0.345 : 0.315;
  const maxHalfW = isInner ? 0.102 : 0.082;

  for (let v = 0; v <= V_STEPS; v++) {
    const t = v / V_STEPS;
    const yBase = t * length;

    // Oriental lily tepal silhouette: narrow base, graceful wide belly, slender tapered tip
    const envelope = Math.sin(Math.pow(t, 0.68) * Math.PI);
    const halfW = maxHalfW * (0.12 + 0.88 * envelope) * (1 - Math.pow(t, 3.2) * 0.22);

    // Graceful outward arch + backward recurved tip near t > 0.72
    const archOut = Math.pow(t, 1.38) * (isInner ? 0.125 : 0.145);
    const recurveBack = Math.max(0, t - 0.68) * Math.max(0, t - 0.68) * 0.42;

    for (let uIdx = 0; uIdx <= U_STEPS; uIdx++) {
      const u = (uIdx / U_STEPS) * 2 - 1; // -1 .. +1
      const x = u * halfW;

      // Pronounced central keel ridge & nectar groove
      const midribKeel = Math.exp(-u * u * 12) * -0.018 * Math.sin(t * Math.PI);
      const cupWall = Math.pow(Math.abs(u), 1.6) * 0.018 * Math.sin(t * Math.PI);
      // Ruffled wavy petal margin near edges
      const edgeWeight = Math.max(0, Math.abs(u) - 0.45) / 0.55;
      const ruffle =
        Math.sin(t * Math.PI * 6.5 + (u > 0 ? 0.6 : 0)) *
        0.0075 *
        edgeWeight *
        Math.sin(t * Math.PI);

      const y = yBase - recurveBack * 0.48;
      const z = archOut + recurveBack + midribKeel + cupWall + ruffle;

      positions.push(x, y, z);
      uvs.push(u * 0.5 + 0.5, 1 - t);
    }
  }

  const rowStride = U_STEPS + 1;
  for (let v = 0; v < V_STEPS; v++) {
    for (let uIdx = 0; uIdx < U_STEPS; uIdx++) {
      const a = v * rowStride + uIdx;
      const b = a + 1;
      const c = (v + 1) * rowStride + uIdx;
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

/** Glossy lanceolate lily leaf with raised center midrib and natural arch */
function buildLeafGeo(): THREE.BufferGeometry {
  const V_STEPS = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let v = 0; v <= V_STEPS; v++) {
    const t = v / V_STEPS;
    const y = t * 0.27;
    const hw = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.036;
    const droop = -t * t * 0.085;
    positions.push(-hw, y, droop + 0.005, 0, y, droop - 0.004, hw, y, droop + 0.005);
    uvs.push(0, t, 0.5, t, 1, t);
  }
  for (let v = 0; v < V_STEPS; v++) {
    const b = v * 3;
    indices.push(b, b + 3, b + 1, b + 1, b + 3, b + 4);
    indices.push(b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Sleek 3-ribbed Oriental lily bud sheath */
function buildBudGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const r = Math.sin(Math.pow(t, 0.68) * Math.PI) * 0.044 * (1 - t * 0.22);
    pts.push(new THREE.Vector2(Math.max(0.001, r), t * 0.24));
  }
  const g = new THREE.LatheGeometry(pts, 18);
  const pos = g.attributes.position as THREE.BufferAttribute;
  // Add subtle 3-ribbed sepal fluting around the bud
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const rib = 1 + Math.cos(ang * 3) * 0.085;
    pos.setX(i, x * rib);
    pos.setZ(i, z * rib);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

interface ScatteredPetal {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  settled: boolean;
  life: number;
}

interface SharedLilyParts {
  outerGeo: THREE.BufferGeometry;
  innerGeo: THREE.BufferGeometry;
  leafGeo: THREE.BufferGeometry;
  budGeo: THREE.BufferGeometry;
  scatterPetalGeo: THREE.BufferGeometry;
  hitSphereGeo: THREE.BufferGeometry;
  antherGeo: THREE.BufferGeometry;
  pollenGeo: THREE.BufferGeometry;
  pistilGeo: THREE.BufferGeometry;
  stigmaGeo: THREE.BufferGeometry;
  dewGeo: THREE.BufferGeometry;
  petalMatOuter: THREE.Material;
  petalMatInner: THREE.Material;
  stemMat: THREE.Material;
  leafMat: THREE.Material;
  budMat: THREE.Material;
  hitMat: THREE.Material;
  filamentMat: THREE.Material;
  antherMat: THREE.Material;
  pollenMat: THREE.Material;
  pistilMat: THREE.Material;
  stigmaMat: THREE.Material;
  dewMat: THREE.Material;
}

interface SingleLilyProps {
  spec: LilyPlacement;
  wind: WindSystem;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  wetnessRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  bloomValuesRef: React.MutableRefObject<number[]>;
  parts: SharedLilyParts;
  paused: boolean;
  onBloom: (id: number) => void;
  onScatterPetals: (origin: THREE.Vector3) => void;
  onHoldFocus: (target: THREE.Vector3 | null) => void;
}

/** The stamens move as one flower head, so bake their static transforms once. */
function LilyStamens({ filamentGeo, parts }: { filamentGeo: THREE.BufferGeometry; parts: SharedLilyParts }) {
  const geometry = useMemo(() => {
    const sets: THREE.BufferGeometry[][] = [[], [], []];
    const parent = new THREE.Object3D();
    const child = new THREE.Object3D();
    for (let i = 0; i < 6; i++) {
      parent.rotation.set(0.14, (i * Math.PI * 2) / 6 + 0.3, 0);
      parent.updateMatrix();
      sets[0].push(filamentGeo.clone().applyMatrix4(parent.matrix));
      child.position.set(0.036, 0.225, 0.025);
      child.rotation.set(0.45, 0, Math.PI / 2);
      child.updateMatrix();
      const antherTransform = new THREE.Matrix4().multiplyMatrices(parent.matrix, child.matrix);
      sets[1].push(parts.antherGeo.clone().applyMatrix4(antherTransform));
      child.position.set(0.036, 0.23, 0.027);
      child.updateMatrix();
      const pollenTransform = new THREE.Matrix4().multiplyMatrices(parent.matrix, child.matrix);
      sets[2].push(parts.pollenGeo.clone().applyMatrix4(pollenTransform));
    }
    return sets.map((set) => {
      const merged = mergeGeometries(set)!;
      set.forEach((item) => item.dispose());
      return merged;
    });
  }, [filamentGeo, parts]);
  useEffect(() => () => geometry.forEach((item) => item.dispose()), [geometry]);
  return <>
    <mesh geometry={geometry[0]} material={parts.filamentMat} />
    <mesh geometry={geometry[1]} material={parts.antherMat} />
    <mesh geometry={geometry[2]} material={parts.pollenMat} />
  </>;
}

function SingleLily({
  spec,
  wind,
  lightStateRef,
  wetnessRef,
  pointerRef,
  inputChannelRef,
  bloomValuesRef,
  parts,
  paused,
  onBloom,
  onScatterPetals,
  onHoldFocus,
}: SingleLilyProps) {
  const { size } = useThree();
  const groupRef = useRef<THREE.Group>(null!);
  const headRef = useRef<THREE.Group>(null!);
  const budRef = useRef<THREE.Mesh>(null!);
  const petalGroupRef = useRef<THREE.Group>(null!);
  const outerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const innerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const stamenGroupRef = useRef<THREE.Group>(null!);
  const dewGroupRef = useRef<THREE.Group>(null!);

  const isOpenGoalRef = useRef(spec.initialBloom >= 0.55);
  const bloomRef = useRef(spec.initialBloom);
  const swayRef = useRef(0);
  const swayVelRef = useRef(0);
  const nodRef = useRef(0);
  const nodVelRef = useRef(0);
  const lastToggleTsRef = useRef(0);
  const lastPinchSeqRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const holdingRef = useRef(false);
  const holdTriggeredRef = useRef(false);

  const groundY = useMemo(() => getTerrainHeight(spec.x, spec.z) - 0.02, [spec.x, spec.z]);
  const headWorldVec = useMemo(
    () => new THREE.Vector3(spec.x + spec.lean, groundY + spec.stemHeight * spec.scale, spec.z),
    [spec.x, spec.lean, spec.z, groundY, spec.stemHeight, spec.scale]
  );

  const stemGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(spec.lean * 0.35, spec.stemHeight * 0.35, 0.02),
      new THREE.Vector3(spec.lean * 0.75, spec.stemHeight * 0.7, 0.03),
      new THREE.Vector3(spec.lean, spec.stemHeight, 0.01),
    ]);
    return new THREE.TubeGeometry(curve, 16, 0.013, 6, false);
  }, [spec.lean, spec.stemHeight]);

  // Curved stamens geometry (shared per lily)
  const filamentGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.018, 0.11, 0.008),
      new THREE.Vector3(0.036, 0.225, 0.025),
    ]);
    return new THREE.TubeGeometry(curve, 8, 0.0028, 4, false);
  }, []);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
      }
      stemGeo.dispose();
      filamentGeo.dispose();
    };
  }, [stemGeo, filamentGeo]);

  const leaves = useMemo(
    () => [
      { y: spec.stemHeight * 0.22, x: spec.lean * 0.2, rotY: 0.4 },
      { y: spec.stemHeight * 0.38, x: spec.lean * 0.38, rotY: 2.3 },
      { y: spec.stemHeight * 0.54, x: spec.lean * 0.58, rotY: 4.1 },
      { y: spec.stemHeight * 0.7, x: spec.lean * 0.78, rotY: 5.5 },
      { y: spec.stemHeight * 0.84, x: spec.lean * 0.9, rotY: 1.5 },
    ],
    [spec.stemHeight, spec.lean]
  );

  const handlePointerDown = useCallback(
    (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
      }
      holdTriggeredRef.current = false;
      holdTimerRef.current = window.setTimeout(() => {
        holdingRef.current = true;
        holdTriggeredRef.current = true;
        onHoldFocus(headWorldVec);
      }, 360);
    },
    [headWorldVec, onHoldFocus]
  );

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdingRef.current) {
      holdingRef.current = false;
      onHoldFocus(null);
    }
  }, [onHoldFocus]);

  const handleClick = useCallback(
    (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      clearHold();
      if (holdTriggeredRef.current) {
        holdTriggeredRef.current = false;
        return;
      }

      const now = performance.now();
      if (now - lastToggleTsRef.current < 140) return;
      lastToggleTsRef.current = now;

      isOpenGoalRef.current = !isOpenGoalRef.current;
      if (isOpenGoalRef.current) {
        onBloom(spec.id);
        onScatterPetals(headWorldVec);
        nodVelRef.current += 0.9;
        swayVelRef.current += 0.28;
        wind.injectGust((spec.x / 40) * 0.5 + 0.5, 0.5, 0.07);
      } else {
        nodVelRef.current -= 0.45;
        swayVelRef.current -= 0.22;
      }
    },
    [clearHold, headWorldVec, onBloom, onScatterPetals, spec.id, spec.x, wind]
  );

  useFrame((_, dt) => {
    bloomValuesRef.current[spec.id] = bloomRef.current;
    if (paused) return;


    const safeDt = Math.min(dt, 0.05);
    const windDisp = wind.sample(spec.x);

    // Stem spring follow-through
    const targetSway = windDisp * 0.095;
    const spring = (targetSway - swayRef.current) * 10.5;
    const damp = -swayVelRef.current * 3.2;
    swayVelRef.current += (spring + damp) * safeDt;
    swayRef.current += swayVelRef.current * safeDt;

    // Bloom head nod in gusts
    const targetNod = Math.abs(windDisp) * 0.085;
    nodVelRef.current += ((targetNod - nodRef.current) * 14 - nodVelRef.current * 4.2) * safeDt;
    nodRef.current += nodVelRef.current * safeDt;

    // Heliotropism + subtle turn toward slow pointer
    let ptrTurnX = 0;
    let ptrTurnY = 0;
    const ptr = pointerRef.current;
    if (ptr.inside && ptr.speed < 120) {
      const nx = (ptr.x / Math.max(1, size.width) - 0.5) * 2;
      const ny = (ptr.y / Math.max(1, size.height) - 0.5) * 2;
      ptrTurnY = THREE.MathUtils.clamp(nx * 0.14, -0.16, 0.16);
      ptrTurnX = THREE.MathUtils.clamp(ny * 0.08, -0.1, 0.1);
    }

    if (groupRef.current) {
      groupRef.current.rotation.z = swayRef.current;
      groupRef.current.rotation.x = swayRef.current * 0.25;
    }

    const light = lightStateRef.current;
    if (headRef.current) {
      const sunFollow = -0.1 * (1 - light.nightFactor * 0.6);
      headRef.current.rotation.x = spec.tiltX + nodRef.current + ptrTurnX;
      headRef.current.rotation.y = sunFollow + ptrTurnY;
    }

    // Smooth repeatable open <-> close interpolation (reverses cleanly mid-flight)
    const goal = isOpenGoalRef.current
      ? Math.max(0.9, 1.0 - light.nightFactor * 0.08)
      : 0.06;
    const alpha = 1 - Math.exp(-safeDt * 2.15);
    bloomRef.current += (goal - bloomRef.current) * alpha;

    const b = bloomRef.current;
    const spread = Math.max(0, (b - 0.16) / 0.84);
    const eased = 1 - Math.pow(1 - spread, 2.1);

    if (budRef.current) {
      const budVis = THREE.MathUtils.clamp(1 - (b - 0.12) / 0.24, 0, 1);
      budRef.current.visible = budVis > 0.02;
      budRef.current.scale.set(1 + spread * 0.45, 1 - spread * 0.14, 1 + spread * 0.45);
    }
    if (petalGroupRef.current) {
      const pScale = THREE.MathUtils.clamp((b - 0.1) / 0.26, 0, 1);
      petalGroupRef.current.visible = pScale > 0.02;
      petalGroupRef.current.scale.setScalar(0.32 + 0.68 * pScale);
    }

    outerRefs.current.forEach((m, i) => {
      if (!m) return;
      const localSpread = THREE.MathUtils.clamp(eased * 1.16 - i * 0.06, 0, 1.0);
      m.rotation.x = THREE.MathUtils.lerp(0.05, 1.18, localSpread);
    });
    innerRefs.current.forEach((m, i) => {
      if (!m) return;
      const localSpread = THREE.MathUtils.clamp(eased * 1.08 - 0.09 - i * 0.06, 0, 1.0);
      m.rotation.x = THREE.MathUtils.lerp(0.02, 1.05, localSpread);
    });

    if (stamenGroupRef.current) {
      const sScale = THREE.MathUtils.clamp((spread - 0.18) / 0.82, 0.001, 1.0);
      stamenGroupRef.current.scale.setScalar(sScale);
      stamenGroupRef.current.visible = spread > 0.18;
    }

    // Morning dew & watering droplets
    if (dewGroupRef.current) {
      const w = Math.max(wetnessRef.current, light.morningDew * 0.72);
      dewGroupRef.current.visible = w > 0.08 && spread > 0.45;
      dewGroupRef.current.scale.setScalar(THREE.MathUtils.clamp(w * 1.2, 0.2, 1.1));
    }
  });

  return (
    <group
      ref={groupRef}
      position={[spec.x, groundY, spec.z]}
      rotation={[0, spec.rotation, 0]}
      scale={spec.scale}
      onPointerDown={handlePointerDown}
      onPointerUp={clearHold}
      onPointerOut={clearHold}
      onClick={handleClick}
      onPointerEnter={() => {
        document.body.style.cursor = 'pointer';
      }}
      onPointerLeave={() => {
        document.body.style.cursor = '';
      }}
    >
      <mesh geometry={stemGeo} material={parts.stemMat} castShadow receiveShadow />

      {leaves.map((lf, idx) => (
        <group key={idx} position={[lf.x, lf.y, 0]} rotation={[0, lf.rotY, 0]}>
          <mesh geometry={parts.leafGeo} material={parts.leafMat} rotation={[0.92, 0, 0]} castShadow receiveShadow />
        </group>
      ))}

      <group ref={headRef} position={[spec.lean, spec.stemHeight, 0.01]} rotation={[spec.tiltX, 0, 0]}>
        <mesh geometry={parts.hitSphereGeo} material={parts.hitMat} position={[0, 0.14, 0.03]} />
        <mesh ref={budRef} geometry={parts.budGeo} material={parts.budMat} castShadow receiveShadow />

        <group ref={petalGroupRef}>
          {[0, 1, 2].map((i) => (
            <group key={`outer-${i}`} rotation={[0, (i * Math.PI * 2) / 3, 0]}>
              <mesh
                ref={(el) => {
                  outerRefs.current[i] = el;
                }}
                geometry={parts.outerGeo}
                material={parts.petalMatOuter}
                rotation={[0.15, 0, 0]}
                castShadow={false}
                receiveShadow
              />
            </group>
          ))}

          {[0, 1, 2].map((i) => (
            <group key={`inner-${i}`} rotation={[0, (i * Math.PI * 2) / 3 + Math.PI / 3, 0]}>
              <mesh
                ref={(el) => {
                  innerRefs.current[i] = el;
                }}
                geometry={parts.innerGeo}
                material={parts.petalMatInner}
                rotation={[0.1, 0, 0]}
                castShadow={false}
                receiveShadow
              />
            </group>
          ))}

          <group ref={stamenGroupRef}>
            <LilyStamens filamentGeo={filamentGeo} parts={parts} />
            <mesh
              geometry={parts.pistilGeo}
              material={parts.pistilMat}
              position={[0, 0.135, 0.01]}
              rotation={[0.12, 0, 0]}
            />
            {[0, 1, 2].map((l) => {
              const la = (l * Math.PI * 2) / 3;
              return (
                <mesh
                  key={l}
                  geometry={parts.stigmaGeo}
                  material={parts.stigmaMat}
                  position={[Math.cos(la) * 0.007, 0.27, 0.042 + Math.sin(la) * 0.007]}
                />
              );
            })}
          </group>

          <group ref={dewGroupRef} visible={false}>
            {[
              [0.08, 0.04, 0.16],
              [-0.07, 0.06, 0.15],
              [0.02, -0.05, 0.18],
            ].map(([dx, dy, dz], i) => (
              <mesh key={i} geometry={parts.dewGeo} material={parts.dewMat} position={[dx, dy, dz]} />
            ))}
          </group>
        </group>
      </group>
    </group>
  );
}

export function LilyGardenBed({
  wind,
  lightStateRef,
  uNightFactor,
  wetnessRef,
  pointerRef,
  inputChannelRef,
  bloomValuesRef,
  onAnyBloom,
  onHoldFocus,
  paused,
}: {
  wind: WindSystem;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  uNightFactor: { value: number };
  wetnessRef: React.MutableRefObject<number>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  bloomValuesRef: React.MutableRefObject<number[]>;
  onAnyBloom: (id: number) => void;
  onHoldFocus: (target: THREE.Vector3 | null) => void;
  paused: boolean;
}) {
  const { gl } = useThree();
  const scatterMeshRef = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const petalPool = useMemo<ScatteredPetal[]>(
    () =>
      Array.from({ length: 24 }, () => ({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        settled: false,
        life: 0,
      })),
    []
  );

  const textures = useMemo(() => {
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();

    const albedo = loader.load('/assets/textures/lily/petal_albedo.png');
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.anisotropy = aniso;

    const normal = loader.load('/assets/textures/lily/petal_normal.png');
    normal.anisotropy = aniso;

    const roughness = loader.load('/assets/textures/lily/petal_roughness.png');
    roughness.anisotropy = aniso;

    return { albedo, normal, roughness };
  }, [gl]);

  const timeUniform = wind.uWindTime;
  const uHumGlow = useMemo(() => ({ value: 0 }), []);

  const parts = useMemo<SharedLilyParts>(() => {
    const makePetalMat = (isInner: boolean) => {
      if (isWebGpuRenderer(gl)) {
        const tsl = getLoadedTslLibrary();
        if (tsl) {
          return tsl.createTslPetalMaterial(
            isInner,
            textures.albedo,
            textures.normal,
            textures.roughness,
            timeUniform,
            uNightFactor,
            uHumGlow
          );
        }
      }
      const m = new THREE.MeshPhysicalMaterial({
        map: textures.albedo,
        normalMap: textures.normal,
        normalScale: new THREE.Vector2(isInner ? 0.65 : 0.55, isInner ? 0.65 : 0.55),
        roughnessMap: textures.roughness,
        color: new THREE.Color(isInner ? '#ffffff' : '#fffdf8'),
        roughness: isInner ? 0.3 : 0.35,
        metalness: 0,
        sheen: isInner ? 0.58 : 0.45,
        sheenColor: new THREE.Color('#fff7df'),
        emissive: new THREE.Color('#382f1b'),
        emissiveIntensity: isInner ? 0.16 : 0.14,
        side: THREE.DoubleSide,
      });
      m.customProgramCacheKey = () => (isInner ? 'lily-petal-inner-v3' : 'lily-petal-outer-v3');
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = timeUniform;
        shader.uniforms.uNightFactor = uNightFactor;
        shader.uniforms.uHumGlow = uHumGlow;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            /* glsl */ `
            #include <common>
            uniform float uWindTime;
            `
          )
          .replace(
            '#include <begin_vertex>',
            /* glsl */ `
            #include <begin_vertex>
            float tipFlutter = pow(clamp(1.0 - uv.y, 0.0, 1.0), 2.2);
            transformed.z += sin(uWindTime * 3.1 + position.x * 18.0 + position.y * 9.0) * 0.005 * tipFlutter;
            `
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            /* glsl */ `
            #include <common>
            uniform float uNightFactor;
            uniform float uHumGlow;
            `
          )
          .replace(
            '#include <dithering_fragment>',
            /* glsl */ `
            vec3 n = normalize(vNormal);
            vec3 v = normalize(vViewPosition);
            float rim = pow(1.0 - abs(dot(n, v)), 1.75);
            float sss = pow(clamp(dot(-v, normalize(vec3(-0.6, 0.4, -0.7))), 0.0, 1.0), 2.2);
            vec3 dayGlow = vec3(0.26, 0.23, 0.13) * (rim * 0.85 + sss * 0.45);
            vec3 moonGlow = vec3(0.22, 0.27, 0.36) * (rim * 1.15 + 0.24);
            gl_FragColor.rgb += mix(dayGlow, moonGlow, clamp(uNightFactor, 0.0, 1.0));
            gl_FragColor.rgb += vec3(0.32, 0.28, 0.16) * (rim * 1.25 + 0.16) * uHumGlow;
            #include <dithering_fragment>
            `
          );
      };
      return m;
    };

    const scatterShape = new THREE.Shape();
    scatterShape.moveTo(0, 0);
    scatterShape.bezierCurveTo(0.024, 0.025, 0.022, 0.075, 0, 0.1);
    scatterShape.bezierCurveTo(-0.022, 0.075, -0.024, 0.025, 0, 0);

    return {
      outerGeo: buildTepalGeo(false),
      innerGeo: buildTepalGeo(true),
      leafGeo: buildLeafGeo(),
      budGeo: buildBudGeo(),
      scatterPetalGeo: new THREE.ShapeGeometry(scatterShape, 6),
      hitSphereGeo: new THREE.SphereGeometry(0.24, 10, 8),
      antherGeo: new THREE.CapsuleGeometry(0.01, 0.03, 4, 6),
      pollenGeo: new THREE.CapsuleGeometry(0.005, 0.024, 4, 5),
      pistilGeo: new THREE.CylinderGeometry(0.0045, 0.006, 0.27, 6),
      stigmaGeo: new THREE.SphereGeometry(0.0085, 6, 5),
      dewGeo: new THREE.SphereGeometry(0.0065, 8, 6),
      petalMatOuter: makePetalMat(false),
      petalMatInner: makePetalMat(true),
      stemMat: new THREE.MeshStandardMaterial({ color: '#395f24', roughness: 0.7 }),
      leafMat: new THREE.MeshStandardMaterial({
        color: '#345a22',
        roughness: 0.46,
        side: THREE.DoubleSide,
      }),
      budMat: new THREE.MeshStandardMaterial({
        map: textures.albedo,
        normalMap: textures.normal,
        roughnessMap: textures.roughness,
        color: new THREE.Color('#dfe6c4'),
        roughness: 0.42,
      }),
      hitMat: new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      }),
      filamentMat: new THREE.MeshStandardMaterial({ color: '#b6ca78', roughness: 0.62 }),
      antherMat: new THREE.MeshStandardMaterial({ color: '#8c3412', roughness: 0.52 }),
      pollenMat: new THREE.MeshStandardMaterial({ color: '#e6b83e', roughness: 0.75 }),
      pistilMat: new THREE.MeshStandardMaterial({ color: '#acc46c', roughness: 0.55 }),
      stigmaMat: new THREE.MeshStandardMaterial({ color: '#c8db88', roughness: 0.4 }),
      dewMat: new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.04,
        metalness: 0.05,
        clearcoat: 1,
      }),
    };
  }, [textures, timeUniform, uNightFactor]);

  const scatterCursorRef = useRef(0);
  const handleScatterPetals = useCallback(
    (origin: THREE.Vector3) => {
      for (let i = 0; i < 3; i++) {
        const sp = petalPool[scatterCursorRef.current];
        scatterCursorRef.current = (scatterCursorRef.current + 1) % petalPool.length;
        sp.active = true;
        sp.pos.set(
          origin.x + (Math.random() - 0.5) * 0.12,
          origin.y,
          origin.z + (Math.random() - 0.5) * 0.12
        );
        sp.vel.set(
          0.14 + Math.random() * 0.22,
          0.04 + Math.random() * 0.08,
          (Math.random() - 0.5) * 0.18
        );
        sp.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        sp.rotVel.set(
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 2.4
        );
        sp.settled = false;
        sp.life = 0;
      }
    },
    [petalPool]
  );

  useFrame((_, dt) => {
    const mesh = scatterMeshRef.current;
    if (!mesh) return;
    const safeDt = Math.min(dt, 0.05);
    let visibleCount = 0;

    for (let i = 0; i < petalPool.length; i++) {
      const sp = petalPool[i];
      if (!sp.active) continue;
      if (!paused) {
        sp.life += safeDt;
        if (sp.life > 14) {
          sp.active = false;
          continue;
        }
        if (!sp.settled) {
          const w = wind.sample(sp.pos.x);
          sp.vel.x += (w * 0.45 - sp.vel.x * 1.5) * safeDt;
          sp.vel.y += (-0.28 - sp.vel.y * 1.8) * safeDt;
          sp.pos.addScaledVector(sp.vel, safeDt);
          sp.rot.x += sp.rotVel.x * safeDt;
          sp.rot.y += sp.rotVel.y * safeDt;
          sp.rot.z += sp.rotVel.z * safeDt;
          const gy = getTerrainHeight(sp.pos.x, sp.pos.z) + 0.012;
          if (sp.pos.y <= gy) {
            sp.pos.y = gy;
            sp.settled = true;
            sp.rot.x = -Math.PI / 2;
            sp.rot.z = 0;
          }
        }
      }
      dummy.position.copy(sp.pos);
      dummy.rotation.copy(sp.rot);
      dummy.scale.setScalar(sp.life > 11 ? Math.max(0, 1 - (sp.life - 11) / 3) : 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(visibleCount++, dummy.matrix);
    }

    mesh.count = visibleCount;
    if (visibleCount > 0) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  useEffect(() => {
    return () => {
      textures.albedo.dispose();
      textures.normal.dispose();
      textures.roughness.dispose();
      parts.outerGeo.dispose();
      parts.innerGeo.dispose();
      parts.leafGeo.dispose();
      parts.budGeo.dispose();
      parts.scatterPetalGeo.dispose();
      parts.hitSphereGeo.dispose();
      parts.antherGeo.dispose();
      parts.pollenGeo.dispose();
      parts.pistilGeo.dispose();
      parts.stigmaGeo.dispose();
      parts.dewGeo.dispose();
      parts.petalMatOuter.dispose();
      parts.petalMatInner.dispose();
      parts.stemMat.dispose();
      parts.leafMat.dispose();
      parts.budMat.dispose();
      parts.hitMat.dispose();
      parts.filamentMat.dispose();
      parts.antherMat.dispose();
      parts.pollenMat.dispose();
      parts.pistilMat.dispose();
      parts.stigmaMat.dispose();
      parts.dewMat.dispose();
    };
  }, [textures, parts]);

  return (
    <>
      {LILY_PLACEMENTS.map((spec) => (
        <SingleLily
          key={spec.id}
          spec={spec}
          wind={wind}
          lightStateRef={lightStateRef}
          wetnessRef={wetnessRef}
          pointerRef={pointerRef}
          inputChannelRef={inputChannelRef}
          bloomValuesRef={bloomValuesRef}
          parts={parts}
          paused={paused}
          onBloom={onAnyBloom}
          onScatterPetals={handleScatterPetals}
          onHoldFocus={onHoldFocus}
        />
      ))}
      <instancedMesh
        ref={scatterMeshRef}
        args={[parts.scatterPetalGeo, parts.petalMatInner, 24]}
        frustumCulled={false}
      />
    </>
  );
}
