import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getTerrainHeight } from './terrainHeight';
import type { PointerTelemetry, ToyMode } from './types';

export const BALL_RADIUS = 0.056;

export interface ToyState {
  toyMode: ToyMode;
  ballActive: boolean;
  ballPos: THREE.Vector3;
  ballVel: THREE.Vector3;
  ballDragging: boolean;
  featherActive: boolean;
  featherPos: THREE.Vector3;
  featherVel: THREE.Vector3;
  treatActive: boolean;
  treatPos: THREE.Vector3;
  treatAge: number;
  treatMaxAge: number;
}

export function createInitialToyState(): ToyState {
  const bx = 1.2;
  const bz = 0.42;
  return {
    toyMode: 'none',
    ballActive: false,
    ballPos: new THREE.Vector3(bx, getTerrainHeight(bx, bz) + BALL_RADIUS, bz),
    ballVel: new THREE.Vector3(-0.45, 0.65, -0.35),
    ballDragging: false,
    featherActive: false,
    featherPos: new THREE.Vector3(1.25, getTerrainHeight(1.25, 0.35) + 0.38, 0.35),
    featherVel: new THREE.Vector3(0, 0, 0),
    treatActive: false,
    treatPos: new THREE.Vector3(1.1, getTerrainHeight(1.1, 0.3) + 0.02, 0.3),
    treatAge: 0,
    treatMaxAge: 6.5,
  };
}

function makeYarnTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#c86c51';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let seed = 4192;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 64; i++) {
    const y = (i / 64) * size;
    const angle = (rand() - 0.5) * 0.55;
    cCtx.save();
    cCtx.translate(size / 2, y);
    cCtx.rotate(angle);
    const shade = Math.floor(175 + rand() * 48);
    const g = Math.floor(92 + rand() * 32);
    const b = Math.floor(72 + rand() * 24);
    cCtx.strokeStyle = `rgb(${shade},${g},${b})`;
    cCtx.lineWidth = 4 + rand() * 4;
    cCtx.beginPath();
    cCtx.moveTo(-size, 0);
    cCtx.lineTo(size, 0);
    cCtx.stroke();
    cCtx.restore();

    bCtx.save();
    bCtx.translate(size / 2, y);
    bCtx.rotate(angle);
    const bv = Math.floor(110 + rand() * 115);
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.lineWidth = 4;
    bCtx.beginPath();
    bCtx.moveTo(-size, 0);
    bCtx.lineTo(size, 0);
    bCtx.stroke();
    bCtx.restore();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

export function CatToys({
  toyMode,
  toyStateRef,
  pointerRef,
  paused,
  onDiscover,
}: {
  toyMode: ToyMode;
  toyStateRef: React.MutableRefObject<ToyState>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  paused: boolean;
  onDiscover?: (label: string) => void;
}) {
  const ballGroupRef = useRef<THREE.Group>(null!);
  const ballMeshRef = useRef<THREE.Mesh>(null!);
  const wandGroupRef = useRef<THREE.Group>(null!);
  const featherTipRef = useRef<THREE.Group>(null!);
  const treatGroupRef = useRef<THREE.Group>(null!);
  const treatRingRef = useRef<THREE.Mesh>(null!);

  // Reusable scratch objects — zero per-frame allocations
  const scratchAxis = useMemo(() => new THREE.Vector3(), []);
  const scratchUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const scratchTarget = useMemo(() => new THREE.Vector3(), []);
  const scratchDelta = useMemo(() => new THREE.Vector3(), []);
  const tipPosRef = useRef(new THREE.Vector3(0.4, 0.55, 0.8));

  const yarnTextures = useMemo(() => makeYarnTextures(), []);
  const ballGeo = useMemo(() => new THREE.SphereGeometry(BALL_RADIUS, 20, 16), []);
  const ballMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: yarnTextures.map,
        bumpMap: yarnTextures.bumpMap,
        bumpScale: 0.008,
        roughness: 0.88,
        metalness: 0.02,
      }),
    [yarnTextures]
  );

  // Sync mode into ref without triggering per-frame React state
  useEffect(() => {
    const st = toyStateRef.current;
    st.toyMode = toyMode;
    st.ballActive = toyMode === 'ball';
    st.featherActive = toyMode === 'feather';
    if (toyMode === 'ball') {
      const groundY = getTerrainHeight(st.ballPos.x, st.ballPos.z);
      st.ballPos.y = Math.max(st.ballPos.y, groundY + BALL_RADIUS);
    }
    if (toyMode === 'feather') {
      const px = THREE.MathUtils.clamp(pointerRef.current.worldX || 0.35, -2.0, 2.3);
      const pz = THREE.MathUtils.clamp(pointerRef.current.worldZ || 0.85, -2.3, 1.85);
      const py = getTerrainHeight(px, pz) + 0.44;
      st.featherPos.set(px, py, pz);
      tipPosRef.current.set(px, py - 0.14, pz);
    }
  }, [toyMode, toyStateRef, pointerRef]);

  useEffect(() => {
    return () => {
      ballGeo.dispose();
      ballMat.dispose();
      yarnTextures.map.dispose();
      yarnTextures.bumpMap.dispose();
    };
  }, [ballGeo, ballMat, yarnTextures]);

  useFrame((_, dt) => {
    const st = toyStateRef.current;
    const safeDt = Math.min(dt, 0.05);

    // 1. Yarn Ball Physics + Ground Rolling
    if (ballGroupRef.current) {
      ballGroupRef.current.visible = st.ballActive;
      if (st.ballActive && !paused) {
        const p = st.ballPos;
        const v = st.ballVel;

        if (!st.ballDragging) {
          v.y -= 9.2 * safeDt;
          p.addScaledVector(v, safeDt);

          // Bounds inside visible garden
          if (p.x < -2.3) {
            p.x = -2.3;
            v.x = Math.abs(v.x) * 0.55;
          } else if (p.x > 2.65) {
            p.x = 2.65;
            v.x = -Math.abs(v.x) * 0.55;
          }
          if (p.z < -3.0) {
            p.z = -3.0;
            v.z = Math.abs(v.z) * 0.55;
          } else if (p.z > 2.05) {
            p.z = 2.05;
            v.z = -Math.abs(v.z) * 0.55;
          }

          const floorY = getTerrainHeight(p.x, p.z) + BALL_RADIUS;
          if (p.y <= floorY) {
            p.y = floorY;
            if (v.y < -0.35) {
              v.y = -v.y * 0.42;
            } else {
              v.y = 0;
            }
            // Terrain slope push + rolling friction
            const gx = (getTerrainHeight(p.x + 0.06, p.z) - getTerrainHeight(p.x - 0.06, p.z)) / 0.12;
            const gz = (getTerrainHeight(p.x, p.z + 0.06) - getTerrainHeight(p.x, p.z - 0.06)) / 0.12;
            v.x -= gx * 2.1 * safeDt;
            v.z -= gz * 2.1 * safeDt;
            const drag = Math.exp(-2.15 * safeDt);
            v.x *= drag;
            v.z *= drag;
          } else {
            const airDrag = Math.exp(-0.35 * safeDt);
            v.x *= airDrag;
            v.z *= airDrag;
          }

          if (ballMeshRef.current) {
            const planarSpeed = Math.hypot(v.x, v.z);
            if (planarSpeed > 0.008) {
              scratchAxis.set(v.x, 0, v.z).cross(scratchUp).normalize();
              if (scratchAxis.lengthSq() > 0.01) {
                ballMeshRef.current.rotateOnWorldAxis(scratchAxis, -(planarSpeed * safeDt) / BALL_RADIUS);
              }
            }
          }
        }
      }
      ballGroupRef.current.position.copy(st.ballPos);
    }

    // 2. Feather Wand Tracking + Cord Tassel Spring
    if (wandGroupRef.current) {
      wandGroupRef.current.visible = st.featherActive;
      if (st.featherActive && !paused) {
        const ptr = pointerRef.current;
        const targetX = ptr.inside ? THREE.MathUtils.clamp(ptr.worldX, -2.1, 2.5) : st.featherPos.x;
        const targetZ = ptr.inside ? THREE.MathUtils.clamp(ptr.worldZ, -2.4, 1.9) : st.featherPos.z;
        const groundY = getTerrainHeight(targetX, targetZ);
        const speedLift = THREE.MathUtils.clamp(ptr.speed * 0.0005, 0, 0.18);
        const targetY = groundY + 0.26 + speedLift;

        scratchTarget.set(targetX, targetY, targetZ);
        scratchDelta.subVectors(scratchTarget, tipPosRef.current);
        st.featherVel.addScaledVector(scratchDelta, safeDt * 18);
        st.featherVel.multiplyScalar(Math.exp(-7.5 * safeDt));
        tipPosRef.current.addScaledVector(st.featherVel, safeDt);
        tipPosRef.current.y = Math.max(getTerrainHeight(tipPosRef.current.x, tipPosRef.current.z) + 0.09, tipPosRef.current.y);
        st.featherPos.copy(tipPosRef.current);

        wandGroupRef.current.position.set(targetX, targetY + 0.22, targetZ);
        if (featherTipRef.current) {
          featherTipRef.current.position.set(
            tipPosRef.current.x - targetX,
            tipPosRef.current.y - (targetY + 0.22),
            tipPosRef.current.z - targetZ
          );
          featherTipRef.current.rotation.z = THREE.MathUtils.clamp(-st.featherVel.x * 0.45, -0.7, 0.7);
          featherTipRef.current.rotation.x = THREE.MathUtils.clamp(st.featherVel.z * 0.45, -0.7, 0.7);
        }
      }
    }

    // 3. Soft Ground Treat / Call Marker
    if (treatGroupRef.current) {
      if (st.treatActive && !paused) {
        st.treatAge += safeDt;
        if (st.treatAge >= st.treatMaxAge) {
          st.treatActive = false;
        }
      }
      treatGroupRef.current.visible = st.treatActive;
      if (st.treatActive) {
        treatGroupRef.current.position.copy(st.treatPos);
        const lifeNorm = 1 - Math.min(1, st.treatAge / st.treatMaxAge);
        const pulse = 1 + Math.sin(st.treatAge * 4.5) * 0.14;
        if (treatRingRef.current) {
          treatRingRef.current.scale.setScalar(pulse * Math.max(0.2, lifeNorm));
        }
      }
    }
  });

  return (
    <>
      {/* Draggable / flickable yarn garden ball */}
      <group
        ref={ballGroupRef}
        visible={false}
        onClick={(e) => {
          e.stopPropagation();
          const st = toyStateRef.current;
          st.ballVel.set(
            (Math.random() - 0.5) * 1.4,
            1.45,
            (Math.random() - 0.5) * 1.4
          );
          onDiscover?.('You tossed the yarn ball across the sunlit grass.');
        }}
        onPointerEnter={() => {
          document.body.style.cursor = 'grab';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      >
        <mesh ref={ballMeshRef} geometry={ballGeo} material={ballMat} castShadow receiveShadow />
      </group>

      {/* Feather wand teaser */}
      <group ref={wandGroupRef} visible={false}>
        <mesh position={[0.14, 0.18, -0.14]} rotation={[0.42, 0.35, 0.42]} castShadow>
          <cylinderGeometry args={[0.005, 0.008, 0.52, 6]} />
          <meshStandardMaterial color="#876642" roughness={0.78} />
        </mesh>
        <group ref={featherTipRef}>
          <mesh position={[0, 0.09, 0]}>
            <cylinderGeometry args={[0.0018, 0.0018, 0.18, 4]} />
            <meshStandardMaterial color="#dfd4bf" roughness={0.9} />
          </mesh>
          <mesh position={[0, -0.02, 0]} rotation={[0.1, 0.3, -0.25]} castShadow>
            <coneGeometry args={[0.028, 0.12, 6]} />
            <meshStandardMaterial color="#e8dcc6" roughness={0.62} />
          </mesh>
          <mesh position={[0.015, -0.04, 0.01]} rotation={[-0.2, -0.4, 0.3]} castShadow>
            <coneGeometry args={[0.022, 0.095, 6]} />
            <meshStandardMaterial color="#4e8f8a" roughness={0.55} />
          </mesh>
        </group>
      </group>

      {/* Gentle biscuit / call crumb when user clicks open lawn */}
      <group ref={treatGroupRef} visible={false}>
        <mesh position={[0, 0.012, 0]} castShadow>
          <dodecahedronGeometry args={[0.024, 0]} />
          <meshStandardMaterial color="#dfc27a" roughness={0.75} />
        </mesh>
        <mesh ref={treatRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
          <ringGeometry args={[0.04, 0.056, 20]} />
          <meshBasicMaterial color="#f6e3a8" transparent opacity={0.55} />
        </mesh>
      </group>
    </>
  );
}
