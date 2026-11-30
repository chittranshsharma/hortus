import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { WindSystem } from './WindSystem';
import { LILY_PLACEMENTS } from './Lilies';
import { getTerrainHeight } from './terrainHeight';
import type { InterpolatedLightState, PointerTelemetry } from './types';
import type { SharedInputChannel } from './InputIntents';
import type { LitLanternTarget } from './Lanterns';

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function buildWingHalfGeo(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(0.32, 0.44, 6, 4);
  geo.translate(side * 0.16, 0, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const span = Math.abs(x) / 0.32;
    pos.setZ(i, Math.sin(span * Math.PI) * 0.026);
    const u = side === 1 ? 0.5 + span * 0.5 : 0.5 - span * 0.5;
    const v = (y + 0.22) / 0.44;
    uv.setXY(i, u, v);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Original procedurally painted iridescent Morpho butterfly wing texture */
function makeProceduralButterflyTex(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawHalfWing = (sign: -1 | 1) => {
    ctx.save();
    ctx.translate(w * 0.5, h * 0.52);
    ctx.scale(sign, 1);

    // Forewing + Hindwing organic silhouette
    const path = new Path2D();
    path.moveTo(0, -34);
    path.bezierCurveTo(64, -155, 198, -220, 242, -118);
    path.bezierCurveTo(254, -55, 224, -8, 178, 14);
    path.bezierCurveTo(222, 42, 212, 138, 135, 192);
    path.bezierCurveTo(75, 224, 24, 176, 0, 102);
    path.closePath();

    // Soft outer dark charcoal wing margin
    ctx.fillStyle = '#17151c';
    ctx.fill(path);

    // Inner iridescent morpho sapphire-cerulean gradient
    ctx.save();
    ctx.clip(path);
    const blueGrad = ctx.createRadialGradient(28, 10, 16, 110, -10, 215);
    blueGrad.addColorStop(0, '#0e4fa8');
    blueGrad.addColorStop(0.28, '#178be6');
    blueGrad.addColorStop(0.62, '#35b7ff');
    blueGrad.addColorStop(0.8, '#0c3f7e');
    blueGrad.addColorStop(0.92, 'rgba(18, 18, 26, 0.96)');
    blueGrad.addColorStop(1, 'rgba(18, 18, 26, 1)');

    ctx.beginPath();
    ctx.ellipse(98, -14, 118, 152, -0.22, 0, Math.PI * 2);
    ctx.fillStyle = blueGrad;
    ctx.fill();

    // Subtle dark wing venation lines radiating from thorax
    ctx.strokeStyle = 'rgba(14, 18, 28, 0.65)';
    ctx.lineWidth = 3.2;
    const veins: Array<[number, number, number, number, number, number]> = [
      [0, -12, 72, -88, 215, -125],
      [0, -4, 92, -52, 212, -62],
      [0, 6, 85, -14, 188, -16],
      [0, 16, 75, 22, 162, 58],
      [0, 24, 62, 68, 132, 152],
      [0, 32, 44, 98, 72, 176],
    ];
    for (const [x0, y0, x1, y1, x2, y2] of veins) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x1, y1, x2, y2);
      ctx.stroke();
    }

    // Ivory marginal flecks inside dark velvet border
    ctx.fillStyle = 'rgba(248, 244, 228, 0.9)';
    const spots: Array<[number, number, number]> = [
      [212, -110, 4.5],
      [224, -84, 4.0],
      [216, -54, 4.2],
      [196, -24, 3.8],
      [172, 45, 4.0],
      [162, 86, 4.2],
      [142, 128, 4.0],
      [112, 164, 3.8],
    ];
    for (const [sx, sy, r] of spots) {
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, r * 1.4, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  };

  drawHalfWing(1);
  drawHalfWing(-1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

interface ButterflyProps {
  wind: WindSystem;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  lilyPositions: THREE.Vector3[];
  bloomValuesRef: React.MutableRefObject<number[]>;
  plantedHeadsRef?: React.MutableRefObject<Array<{ active: boolean; pos: THREE.Vector3; bloom: number }>>;
  butterflyPosRef: React.MutableRefObject<THREE.Vector3>;
  paused: boolean;
}

export function Butterfly({
  wind,
  pointerRef,
  inputChannelRef,
  lilyPositions,
  bloomValuesRef,
  plantedHeadsRef,
  butterflyPosRef,
  paused,
}: ButterflyProps) {
  const { gl } = useThree();
  const groupRef = useRef<THREE.Group>(null!);
  const leftWingRef = useRef<THREE.Mesh>(null!);
  const rightWingRef = useRef<THREE.Mesh>(null!);

  const posRef = useRef(new THREE.Vector3(0.45, 1.38, 0.35));
  const velRef = useRef(new THREE.Vector3(0.18, 0.02, -0.05));
  const orbitPhaseRef = useRef(0);
  const flapRef = useRef(0);
  const flapSpeedRef = useRef(8.0);
  const swerveTimerRef = useRef(0);
  const swerveSideRef = useRef(1);
  const perchLilyIdxRef = useRef(0);
  const perchedRef = useRef(false);

  // Reusable scratch vectors — zero allocations in useFrame
  const scratchTarget = useMemo(() => new THREE.Vector3(), []);
  const scratchDelta = useMemo(() => new THREE.Vector3(), []);
  const scratchSteer = useMemo(() => new THREE.Vector3(), []);

  const wingTex = useMemo(
    () => makeProceduralButterflyTex(Math.min(8, gl.capabilities.getMaxAnisotropy())),
    [gl]
  );

  const leftGeo = useMemo(() => buildWingHalfGeo(-1), []);
  const rightGeo = useMemo(() => buildWingHalfGeo(1), []);

  const wingMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: wingTex,
        transparent: true,
        alphaTest: 0.16,
        side: THREE.DoubleSide,
        roughness: 0.32,
        metalness: 0.16,
      }),
    [wingTex]
  );

  useEffect(() => {
    return () => {
      leftGeo.dispose();
      rightGeo.dispose();
      wingMat.dispose();
      wingTex.dispose();
    };
  }, [leftGeo, rightGeo, wingMat, wingTex]);

  useFrame((_, dt) => {
    if (paused) return;

    const safeDt = Math.min(dt, 0.05);
    const ptr = pointerRef.current;
    const pos = posRef.current;
    const vel = velRef.current;

    orbitPhaseRef.current += safeDt;
    const t = orbitPhaseRef.current;

    if (swerveTimerRef.current > 0) {
      swerveTimerRef.current = Math.max(0, swerveTimerRef.current - safeDt);
    }

    // Brief swerve on huge rapid cursor flick, never permanently fleeing
    if (ptr.inside && ptr.speed > 560 && swerveTimerRef.current <= 0) {
      swerveTimerRef.current = 0.65;
      swerveSideRef.current = Math.sin(t * 7.0) >= 0 ? 1 : -1;
      perchedRef.current = false;
    }

    const hand = inputChannelRef?.current;
    const handLanding = Boolean(hand?.handActive && hand.handIndexSteady);
    const pointerIdle = (!ptr.inside || ptr.idleSeconds > 3.5) && !hand?.handActive;

    if (handLanding && hand) {
      // Stage 6 gesture: perch right onto the tracked index fingertip
      scratchTarget.set(
        clamp(hand.handWorldX, -5.5, 5.5),
        clamp(hand.handWorldY + 0.08, 0.35, 2.8),
        clamp(hand.handWorldZ, -6.5, 4.5)
      );
      scratchDelta.subVectors(scratchTarget, pos);
      const dist = scratchDelta.length();
      if (dist < 0.08) {
        perchedRef.current = true;
        vel.multiplyScalar(Math.exp(-8 * safeDt));
        pos.lerp(scratchTarget, clamp(safeDt * 5, 0, 1));
        flapSpeedRef.current = lerp(flapSpeedRef.current, 1.8, safeDt * 3.5);
      } else {
        perchedRef.current = false;
        scratchSteer.copy(scratchDelta).normalize().multiplyScalar(clamp(dist * 1.8, 0.8, 2.4));
        flapSpeedRef.current = lerp(flapSpeedRef.current, 9.0, safeDt * 3);
      }
    } else if (pointerIdle && lilyPositions.length > 0) {
      // Find closest currently open hero OR planted lily
      let bestPos = lilyPositions[0];
      let bestDistSq = 9999;
      for (let i = 0; i < lilyPositions.length; i++) {
        const b = bloomValuesRef.current[i] ?? 0;
        if (b >= 0.68) {
          const dSq = pos.distanceToSquared(lilyPositions[i]);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPos = lilyPositions[i];
          }
        }
      }
      const pHeads = plantedHeadsRef?.current;
      if (pHeads) {
        for (let i = 0; i < pHeads.length; i++) {
          const ph = pHeads[i];
          if (ph.active && ph.bloom >= 0.68) {
            const dSq = pos.distanceToSquared(ph.pos);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestPos = ph.pos;
            }
          }
        }
      }

      scratchTarget.set(bestPos.x, bestPos.y + 0.16, bestPos.z);
      scratchDelta.subVectors(scratchTarget, pos);
      const dist = scratchDelta.length();

      if (dist < 0.08) {
        perchedRef.current = true;
        vel.multiplyScalar(Math.exp(-8 * safeDt));
        pos.lerp(scratchTarget, clamp(safeDt * 4.2, 0, 1));
        flapSpeedRef.current = lerp(flapSpeedRef.current, 1.8, safeDt * 3.5);
      } else {
        perchedRef.current = false;
        scratchSteer.copy(scratchDelta).normalize().multiplyScalar(clamp(dist * 1.4, 0.7, 2.2));
        flapSpeedRef.current = lerp(flapSpeedRef.current, 8.5, safeDt * 3);
      }
    } else {
      // Continuous cursor or hand follow with organic flutter & circling orbit
      perchedRef.current = false;
      const followX = hand?.handActive ? hand.handWorldX : ptr.worldX;
      const followZ = hand?.handActive ? hand.handWorldZ : ptr.worldZ;
      const baseX = clamp(followX, -6.5, 6.5);
      const baseZ = clamp(followZ, -7.5, 5.5);
      const groundAtTarget = getTerrainHeight(baseX, baseZ);
      const baseY = clamp(Math.max(groundAtTarget + 0.52, 0.92 + Math.sin(t * 1.3) * 0.16), 0.55, 2.25);

      const orbitX = Math.sin(t * 2.15) * 0.24 + (swerveTimerRef.current > 0 ? swerveSideRef.current * 0.75 : 0);
      const orbitY = Math.cos(t * 2.65) * 0.12 + (swerveTimerRef.current > 0 ? 0.35 : 0);
      const orbitZ = Math.cos(t * 1.85) * 0.22;

      scratchTarget.set(
        clamp(baseX + orbitX, -2.4, 2.8),
        clamp(baseY + orbitY, groundAtTarget + 0.35, 2.35),
        clamp(baseZ + orbitZ, -2.8, 1.95)
      );

      scratchDelta.subVectors(scratchTarget, pos);
      const dist = scratchDelta.length();
      if (dist > 0.04) {
        const pull = swerveTimerRef.current > 0 ? 3.2 : clamp(dist * 2.1, 0.5, 3.1);
        scratchSteer.copy(scratchDelta).normalize().multiplyScalar(pull);
      } else {
        scratchSteer.set(0, 0, 0);
      }
      const targetFlap = 7.2 + clamp(vel.length() * 3.8, 0, 7.5);
      flapSpeedRef.current = lerp(flapSpeedRef.current, targetFlap, safeDt * 5);
    }

    if (!perchedRef.current) {
      const wx = wind.sample(pos.x);
      scratchSteer.x += wx * 0.35;
      vel.addScaledVector(scratchSteer, safeDt);
      vel.multiplyScalar(Math.exp(-2.1 * safeDt));
      vel.clampLength(0, swerveTimerRef.current > 0 ? 3.1 : 2.15);
      vel.y += Math.sin(t * 2.4) * 0.22 * safeDt;
      pos.addScaledVector(vel, safeDt);
    }

    const groundNow = getTerrainHeight(pos.x, pos.z);
    pos.x = clamp(pos.x, -7.0, 7.0);
    pos.y = clamp(pos.y, groundNow + 0.32, 2.8);
    pos.z = clamp(pos.z, -8.0, 6.0);
    butterflyPosRef.current.copy(pos);

    if (groupRef.current) {
      groupRef.current.position.copy(pos);
      const speed = vel.length();
      if (!perchedRef.current && speed > 0.06) {
        const heading = Math.atan2(vel.x, vel.z);
        // Smooth shortest-arc angular blend
        let diff = heading - groupRef.current.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        groupRef.current.rotation.y += diff * clamp(safeDt * 6.5, 0, 1);

        const bank = clamp(-diff * 0.38, -0.45, 0.45);
        groupRef.current.rotation.z = lerp(groupRef.current.rotation.z, bank, safeDt * 5);
        groupRef.current.rotation.x = lerp(groupRef.current.rotation.x, 0.42 - vel.y * 0.18, safeDt * 5);
      } else {
        groupRef.current.rotation.z = lerp(groupRef.current.rotation.z, 0, safeDt * 4);
      }

      flapRef.current += flapSpeedRef.current * safeDt;
      const flapAngle = perchedRef.current
        ? lerp(0.18, 1.02, Math.sin(t * 1.15) * 0.5 + 0.5)
        : Math.sin(flapRef.current) * 0.88 + 0.14;

      if (leftWingRef.current) leftWingRef.current.rotation.z = -flapAngle;
      if (rightWingRef.current) rightWingRef.current.rotation.z = flapAngle;
    }
  });

  return (
    <group ref={groupRef} position={[0.45, 1.38, 0.35]} rotation={[0.45, 0.3, 0]} scale={0.48}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <capsuleGeometry args={[0.018, 0.14, 4, 6]} />
        <meshStandardMaterial color="#1b120b" roughness={0.7} />
      </mesh>
      <mesh
        ref={leftWingRef}
        geometry={leftGeo}
        material={wingMat}
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
      />
      <mesh
        ref={rightWingRef}
        geometry={rightGeo}
        material={wingMat}
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
      />
    </group>
  );
}

/** Fuzzy honeybee visiting both white lilies and purple lavender spires */
export function Bee({
  lilyPositions,
  beePosRef,
  paused,
  onDiscover,
}: {
  lilyPositions: THREE.Vector3[];
  beePosRef: React.MutableRefObject<THREE.Vector3>;
  paused: boolean;
  onDiscover?: (msg: string) => void;
}) {
  const groupRef = useRef<THREE.Group>(null!);
  const posRef = useRef(new THREE.Vector3(0.2, 1.05, 0.6));
  const velRef = useRef(new THREE.Vector3(0.1, 0, 0));
  const targetRef = useRef(new THREE.Vector3(0.72, 1.2, 0.15));
  const modeTimerRef = useRef(2.0);
  const wingPhaseRef = useRef(0);
  const scratchToTarget = useMemo(() => new THREE.Vector3(), []);

  const stops = useMemo(
    () => [
      ...lilyPositions,
      new THREE.Vector3(1.4, getTerrainHeight(1.4, -3.5) + 0.36, -3.5),
      new THREE.Vector3(1.85, getTerrainHeight(1.85, -3.15) + 0.36, -3.15),
    ],
    [lilyPositions]
  );

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    modeTimerRef.current -= safeDt;

    if (modeTimerRef.current <= 0 && stops.length > 0) {
      const target = stops[Math.floor(Math.random() * stops.length)];
      targetRef.current.set(
        target.x + (Math.random() - 0.5) * 0.25,
        target.y + 0.08 + Math.random() * 0.14,
        target.z + (Math.random() - 0.5) * 0.25
      );
      modeTimerRef.current = 2.6 + Math.random() * 2.5;
    }

    const pos = posRef.current;
    const vel = velRef.current;
    scratchToTarget.subVectors(targetRef.current, pos);
    if (scratchToTarget.length() > 0.08) {
      vel.addScaledVector(scratchToTarget.normalize(), safeDt * 1.4);
    }
    vel.multiplyScalar(Math.exp(-2.5 * safeDt));
    vel.x += (Math.random() - 0.5) * 0.04;
    vel.y += (Math.random() - 0.5) * 0.03;
    vel.z += (Math.random() - 0.5) * 0.04;
    vel.clampLength(0, 1.15);
    pos.addScaledVector(vel, safeDt);
    beePosRef.current.copy(pos);

    if (groupRef.current) {
      groupRef.current.position.copy(pos);
      if (vel.length() > 0.05) {
        groupRef.current.rotation.y = Math.atan2(vel.x, vel.z);
      }
      wingPhaseRef.current += safeDt * 38;
      const wr = Math.sin(wingPhaseRef.current) * 0.65;
      if (groupRef.current.children[2]) groupRef.current.children[2].rotation.z = wr;
      if (groupRef.current.children[3]) groupRef.current.children[3].rotation.z = -wr;
    }
  });

  return (
    <group
      ref={groupRef}
      scale={0.046}
      onClick={(e) => {
        e.stopPropagation();
        modeTimerRef.current = 0;
        onDiscover?.('You found the honeybee gathering pollen among the lilies and lavender.');
      }}
    >
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <capsuleGeometry args={[0.45, 0.9, 5, 8]} />
        <meshStandardMaterial color="#e6a818" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.46, 0.09, 6, 12]} />
        <meshStandardMaterial color="#23190f" roughness={0.7} />
      </mesh>
      <mesh position={[-0.45, 0.35, 0]} rotation={[0.3, 0, -0.4]}>
        <planeGeometry args={[1.0, 0.55]} />
        <meshStandardMaterial color="#e8f4ff" transparent opacity={0.62} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.45, 0.35, 0]} rotation={[0.3, 0, 0.4]}>
        <planeGeometry args={[1.0, 0.55]} />
        <meshStandardMaterial color="#e8f4ff" transparent opacity={0.62} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** Tiny red ladybug climbing the foreground lily stem */
export function Ladybug({
  paused,
  onDiscover,
}: {
  paused: boolean;
  onDiscover?: (msg: string) => void;
}) {
  const groupRef = useRef<THREE.Group>(null!);
  const tRef = useRef(0.38);
  const dirRef = useRef(1);
  const pauseRef = useRef(0);

  const hero = LILY_PLACEMENTS[0];
  const baseY = useMemo(() => getTerrainHeight(hero.x, hero.z), [hero.x, hero.z]);

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    if (pauseRef.current > 0) {
      pauseRef.current -= safeDt;
      return;
    }
    tRef.current = clamp(tRef.current + safeDt * 0.08 * dirRef.current, 0.16, 0.86);
    if (tRef.current >= 0.86 || tRef.current <= 0.16) {
      dirRef.current *= -1;
      pauseRef.current = 1.8;
    }
    if (groupRef.current) {
      groupRef.current.position.set(
        hero.x + hero.lean * tRef.current * 0.65,
        baseY + tRef.current * hero.stemHeight,
        hero.z + 0.02
      );
    }
  });

  return (
    <group
      ref={groupRef}
      scale={0.024}
      onClick={(e) => {
        e.stopPropagation();
        pauseRef.current = 2.0;
        dirRef.current *= -1;
        onDiscover?.('You spotted the ladybug climbing the sunlit lily stem.');
      }}
    >
      <mesh castShadow>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color="#c92214" roughness={0.35} />
      </mesh>
      {[
        [-0.38, 0.68, 0.25],
        [0.38, 0.68, 0.25],
        [-0.36, 0.65, -0.22],
        [0.36, 0.65, -0.22],
      ].map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]}>
          <sphereGeometry args={[0.2, 6, 4]} />
          <meshStandardMaterial color="#141414" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/** Small English garden robin perched on the dry-stone wall; hops and flies off when startled */
export function WallBird({
  paused,
  onDiscover,
}: {
  paused: boolean;
  onDiscover?: (msg: string) => void;
}) {
  const groupRef = useRef<THREE.Group>(null!);
  const headRef = useRef<THREE.Group>(null!);
  const leftWingRef = useRef<THREE.Mesh>(null!);
  const rightWingRef = useRef<THREE.Mesh>(null!);

  const wallY = useMemo(() => getTerrainHeight(-1.2, -5.1) + 1.07, []);
  const posRef = useRef(new THREE.Vector3(-1.35, wallY, -4.95));
  const returnDest = useMemo(() => new THREE.Vector3(-1.2, getTerrainHeight(-1.2, -5.0) + 1.07, -4.95), []);
  const targetXRef = useRef(-0.75);
  const flightStateRef = useRef<'perched' | 'hop' | 'flying' | 'returning'>('perched');
  const timerRef = useRef(3.2);
  const elapsedRef = useRef(0);
  const flapRef = useRef(0);

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    elapsedRef.current += safeDt;
    const t = elapsedRef.current;
    timerRef.current -= safeDt;
    const pos = posRef.current;

    if (flightStateRef.current === 'perched') {
      if (headRef.current) {
        headRef.current.rotation.y = Math.sin(t * 2.4) * 0.42;
        headRef.current.rotation.z = Math.sin(t * 3.1) * 0.14;
      }
      if (timerRef.current <= 0) {
        flightStateRef.current = 'hop';
        targetXRef.current = -2.1 + Math.random() * 1.9;
        timerRef.current = 0.7;
      }
    } else if (flightStateRef.current === 'hop') {
      const p = clamp(1 - timerRef.current / 0.7, 0, 1);
      pos.x = lerp(pos.x, targetXRef.current, safeDt * 4.5);
      pos.y = getTerrainHeight(pos.x, -5.0) + 1.07 + Math.sin(p * Math.PI) * 0.12;
      if (timerRef.current <= 0) {
        flightStateRef.current = 'perched';
        timerRef.current = 2.5 + Math.random() * 2.8;
      }
    } else if (flightStateRef.current === 'flying') {
      pos.x -= safeDt * 1.6;
      pos.y += safeDt * 1.35;
      pos.z += safeDt * 0.7;
      flapRef.current += safeDt * 26;
      if (timerRef.current <= 0) {
        flightStateRef.current = 'returning';
        timerRef.current = 3.2;
      }
    } else if (flightStateRef.current === 'returning') {
      pos.lerp(returnDest, safeDt * 1.4);
      flapRef.current += safeDt * 18;
      if (pos.distanceTo(returnDest) < 0.08) {
        flightStateRef.current = 'perched';
        timerRef.current = 4.0;
      }
    }

    if (groupRef.current) {
      groupRef.current.position.copy(pos);
      const isFlap = flightStateRef.current === 'flying' || flightStateRef.current === 'returning';
      const flap = isFlap ? Math.sin(flapRef.current) * 0.75 : 0;
      if (leftWingRef.current) leftWingRef.current.rotation.z = flap;
      if (rightWingRef.current) rightWingRef.current.rotation.z = -flap;
    }
  });

  return (
    <group
      ref={groupRef}
      position={[-1.35, wallY, -4.95]}
      rotation={[0, 0.65, 0]}
      scale={0.88}
      onClick={(e) => {
        e.stopPropagation();
        if (flightStateRef.current !== 'flying') {
          flightStateRef.current = 'flying';
          timerRef.current = 2.0;
          onDiscover?.('You startled the little garden robin on the mossy stone wall.');
        }
      }}
    >
      <mesh rotation={[0.35, 0, 0]} castShadow>
        <sphereGeometry args={[0.068, 10, 8]} />
        <meshStandardMaterial color="#6e543e" roughness={0.85} />
      </mesh>
      <mesh position={[0, -0.01, 0.042]}>
        <sphereGeometry args={[0.048, 8, 6]} />
        <meshStandardMaterial color="#c95d32" roughness={0.82} />
      </mesh>
      <group ref={headRef} position={[0, 0.055, 0.032]}>
        <mesh castShadow>
          <sphereGeometry args={[0.042, 8, 6]} />
          <meshStandardMaterial color="#684e38" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0, 0.046]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.011, 0.034, 5]} />
          <meshStandardMaterial color="#2a241d" roughness={0.6} />
        </mesh>
      </group>
      <mesh position={[0, 0.015, -0.085]} rotation={[-0.45, 0, 0]}>
        <boxGeometry args={[0.036, 0.008, 0.09]} />
        <meshStandardMaterial color="#584330" roughness={0.9} />
      </mesh>
      <mesh ref={leftWingRef} position={[-0.055, 0.01, 0]}>
        <boxGeometry args={[0.08, 0.012, 0.075]} />
        <meshStandardMaterial color="#5f4733" roughness={0.85} />
      </mesh>
      <mesh ref={rightWingRef} position={[0.055, 0.01, 0]}>
        <boxGeometry args={[0.08, 0.012, 0.075]} />
        <meshStandardMaterial color="#5f4733" roughness={0.85} />
      </mesh>
    </group>
  );
}

/** Iridescent dragonfly skimming in figure-8 loops over the meadow & lilies */
export function Dragonfly({ paused }: { paused: boolean }) {
  const groupRef = useRef<THREE.Group>(null!);
  const wingPhase = useRef(0);
  const elapsedRef = useRef(0);

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    elapsedRef.current += safeDt;
    const t = elapsedRef.current * 0.65;
    const x = 0.35 + Math.sin(t) * 1.45;
    const z = -0.35 + Math.sin(t * 2) * 0.75;
    const y = 1.15 + Math.sin(t * 3.1) * 0.16;

    if (groupRef.current) {
      const dx = Math.cos(t) * 1.45 * 0.65;
      const dz = Math.cos(t * 2) * 0.75 * 1.3;
      groupRef.current.position.set(x, y, z);
      groupRef.current.rotation.y = Math.atan2(dx, dz);
      wingPhase.current += safeDt * 42;
      const w = Math.sin(wingPhase.current) * 0.4;
      for (let i = 1; i <= 4; i++) {
        const ch = groupRef.current.children[i];
        if (ch) ch.rotation.z = (i % 2 === 0 ? 1 : -1) * w;
      }
    }
  });

  return (
    <group ref={groupRef} scale={0.6}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <capsuleGeometry args={[0.011, 0.16, 4, 6]} />
        <meshStandardMaterial color="#2a7a78" roughness={0.3} metalness={0.55} />
      </mesh>
      {[
        [-0.06, 0.01, 0.02],
        [0.06, 0.01, 0.02],
        [-0.055, 0.01, -0.015],
        [0.055, 0.01, -0.015],
      ].map(([wx, wy, wz], i) => (
        <mesh key={i} position={[wx, wy, wz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.11, 0.026]} />
          <meshStandardMaterial color="#e8f6ff" transparent opacity={0.52} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** Garden snail creeping slowly along the mossy stone wall */
export function WallSnail({
  paused,
  onDiscover,
}: {
  paused: boolean;
  onDiscover?: (msg: string) => void;
}) {
  const groupRef = useRef<THREE.Group>(null!);
  const tuckedRef = useRef(0);
  const progressRef = useRef(0);

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    if (tuckedRef.current > 0) tuckedRef.current -= safeDt;
    else progressRef.current += safeDt * 0.03;

    const x = -0.3 + Math.sin(progressRef.current) * 0.85;
    const y = getTerrainHeight(x, -4.85) + 0.62;
    if (groupRef.current) {
      groupRef.current.position.set(x, y, -4.83);
      groupRef.current.scale.setScalar(tuckedRef.current > 0 ? 0.68 : 1.0);
    }
  });

  return (
    <group
      ref={groupRef}
      onClick={(e) => {
        e.stopPropagation();
        tuckedRef.current = 2.4;
        onDiscover?.('You found the little garden snail tucked onto the mossy stone wall.');
      }}
    >
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <capsuleGeometry args={[0.014, 0.055, 4, 6]} />
        <meshStandardMaterial color="#9c8a6c" roughness={0.65} />
      </mesh>
      <mesh position={[-0.005, 0.024, 0]}>
        <sphereGeometry args={[0.026, 8, 6]} />
        <meshStandardMaterial color="#6e4b2e" roughness={0.45} />
      </mesh>
    </group>
  );
}

export function PollenMotes({
  lightStateRef,
  inputChannelRef,
  paused,
}: {
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  paused: boolean;
}) {
  const count = 48;
  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const matRef = useRef<THREE.MeshStandardMaterial>(null!);
  const elapsedRef = useRef(0);
  const data = useMemo(
    () =>
      Array.from({ length: count }, () => ({
        pos: new THREE.Vector3((Math.random() - 0.35) * 5, 0.4 + Math.random() * 1.8, (Math.random() - 0.5) * 4),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.12, 0.03 + Math.random() * 0.04, (Math.random() - 0.5) * 0.1),
        phase: Math.random() * Math.PI * 2,
        life: Math.random() * 7,
        maxLife: 6 + Math.random() * 5,
      })),
    []
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((_, dt) => {
    if (!meshRef.current || paused) return;
    const safeDt = Math.min(dt, 0.05);
    elapsedRef.current += safeDt;
    const t = elapsedRef.current;

    if (matRef.current) {
      const humPulse = inputChannelRef?.current?.humLevel ?? 0;
      const nightMix = 1 - lightStateRef.current.nightFactor * 0.75;
      matRef.current.opacity = clamp(0.18 + 0.54 * nightMix + humPulse * 0.28, 0.18, 0.98);
      matRef.current.emissiveIntensity = 0.45 + humPulse * 1.4;
    }

    for (let i = 0; i < data.length; i++) {
      const m = data[i];
      m.life += safeDt;
      if (m.life > m.maxLife) {
        m.life = 0;
        m.pos.set((Math.random() - 0.35) * 5, 0.4 + Math.random() * 1.8, (Math.random() - 0.5) * 4);
      }
      m.pos.x += (m.vel.x + Math.sin(t * 0.5 + m.phase) * 0.05) * safeDt;
      m.pos.y += (m.vel.y + Math.cos(t * 0.7 + m.phase) * 0.03) * safeDt;
      m.pos.z += m.vel.z * safeDt;

      const alpha = Math.sin((m.life / m.maxLife) * Math.PI);
      dummy.position.copy(m.pos);
      dummy.scale.setScalar(alpha * 0.008);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[1, 5, 4]} />
      <meshStandardMaterial
        ref={matRef}
        color="#f5df78"
        emissive="#e0b840"
        emissiveIntensity={0.45}
        transparent
        opacity={0.72}
      />
    </instancedMesh>
  );
}

/** Falling leaves & dandelion seed fluff drifting lazily from the canopy */
export function CanopyDrifters({ wind, paused }: { wind: WindSystem; paused: boolean }) {
  const count = 18;
  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const elapsedRef = useRef(0);
  const data = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        pos: new THREE.Vector3(-1.8 + Math.random() * 3.2, 1.5 + Math.random() * 1.4, -2.8 + Math.random() * 3.0),
        phase: i * 1.7,
        rot: new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3),
        isSeed: i % 3 === 0,
      })),
    []
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((_, dt) => {
    if (!meshRef.current || paused) return;
    const safeDt = Math.min(dt, 0.05);
    elapsedRef.current += safeDt;
    const t = elapsedRef.current;

    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      const w = wind.sample(d.pos.x);
      d.pos.x += (w * 0.35 + Math.sin(t * 0.8 + d.phase) * 0.08) * safeDt;
      d.pos.y -= (d.isSeed ? 0.06 : 0.14) * safeDt;
      d.pos.z += Math.cos(t * 0.6 + d.phase) * 0.05 * safeDt;
      d.rot.x += safeDt * 0.9;
      d.rot.y += safeDt * 0.7;

      if (d.pos.y < getTerrainHeight(d.pos.x, d.pos.z) + 0.05) {
        d.pos.set(-2.0 + Math.random() * 2.6, 2.2 + Math.random() * 0.6, -2.8 + Math.random() * 2.2);
      }

      dummy.position.copy(d.pos);
      dummy.rotation.copy(d.rot);
      dummy.scale.setScalar(d.isSeed ? 0.65 : 1.0);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <planeGeometry args={[0.032, 0.018]} />
      <meshStandardMaterial color="#b4be72" side={THREE.DoubleSide} roughness={0.7} />
    </instancedMesh>
  );
}

export function Fireflies({
  lightStateRef,
  inputChannelRef,
  litLanternsRef,
  paused,
}: {
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  litLanternsRef?: React.MutableRefObject<LitLanternTarget[]>;
  paused: boolean;
}) {
  const count = 26;
  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const matRef = useRef<THREE.MeshStandardMaterial>(null!);
  const elapsedRef = useRef(0);
  const data = useMemo(
    () =>
      Array.from({ length: count }, () => ({
        pos: new THREE.Vector3((Math.random() - 0.4) * 6, 0.35 + Math.random() * 1.4, (Math.random() - 0.5) * 5),
        phase: Math.random() * Math.PI * 2,
        blinkSpeed: 1.0 + Math.random() * 1.5,
      })),
    []
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((_, dt) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const opacity = lightStateRef.current.fireflyAlpha;
    const vis = opacity > 0.02;
    mesh.visible = vis;
    if (!vis || paused) return;

    if (matRef.current) {
      const humPulse = inputChannelRef?.current?.humLevel ?? 0;
      matRef.current.opacity = clamp(opacity + humPulse * 0.35, 0, 1);
      matRef.current.emissiveIntensity = 2.8 + humPulse * 2.4;
    }

    const safeDt = Math.min(dt, 0.05);
    elapsedRef.current += safeDt;
    const t = elapsedRef.current;

    const lanternList = litLanternsRef?.current;

    for (let i = 0; i < data.length; i++) {
      const ff = data[i];
      let nearLantern = false;

      // Steer gently toward nearest lit lantern within 3.2m when illuminated
      if (lanternList && lanternList.length > 0) {
        let bestL: LitLanternTarget | null = null;
        let bestDSq = 10.5;
        for (let k = 0; k < lanternList.length; k++) {
          const ln = lanternList[k];
          if (!ln.active || ln.glow < 0.25) continue;
          const dSq = ff.pos.distanceToSquared(ln.pos);
          if (dSq < bestDSq) {
            bestDSq = dSq;
            bestL = ln;
          }
        }
        if (bestL) {
          nearLantern = bestDSq < 1.6;
          const orbA = t * 1.3 + ff.phase;
          const orbX = bestL.pos.x + Math.cos(orbA) * 0.42;
          const orbY = bestL.pos.y + 0.14 + Math.sin(t * 2.0 + ff.phase) * 0.12;
          const orbZ = bestL.pos.z + Math.sin(orbA) * 0.42;
          ff.pos.x += (orbX - ff.pos.x) * safeDt * 0.9;
          ff.pos.y += (orbY - ff.pos.y) * safeDt * 0.9;
          ff.pos.z += (orbZ - ff.pos.z) * safeDt * 0.9;
        }
      }

      ff.pos.x += Math.sin(t * 0.4 + ff.phase) * 0.18 * safeDt;
      ff.pos.y += Math.cos(t * 0.5 + ff.phase * 1.3) * 0.12 * safeDt;
      ff.pos.z += Math.sin(t * 0.3 + ff.phase * 0.7) * 0.15 * safeDt;

      const blink = Math.pow(Math.max(0, Math.sin(t * ff.blinkSpeed + ff.phase)), 3);
      const glowScale = nearLantern ? 1.35 : 1.0;
      dummy.position.copy(ff.pos);
      dummy.scale.setScalar((blink * opacity * 0.022 + 0.002) * glowScale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false} visible={false}>
      <sphereGeometry args={[1, 6, 5]} />
      <meshStandardMaterial
        ref={matRef}
        color="#c6ff7a"
        emissive="#8fff44"
        emissiveIntensity={2.8}
        transparent
        opacity={0}
      />
    </instancedMesh>
  );
}
