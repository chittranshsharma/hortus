import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { getSoilBedWeight, getTerrainHeight } from './terrainHeight';
import { BALL_RADIUS, type ToyState } from './CatToys';

export type KnockPropId = 'pot' | 'can' | 'bucket';

export interface KnockablePropRuntime {
  id: KnockPropId;
  label: string;
  homeX: number;
  homeZ: number;
  homeYaw: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  tiltAngle: number; // 0 = upright, ~1.48 = tipped on side
  tiltVel: number;
  dirX: number;
  dirZ: number;
  radius: number;
  height: number;
  tipped: boolean;
  recovering: boolean;
  cooldown: number;
}

export interface KnockedPropsSharedState {
  props: KnockablePropRuntime[];
  anyTipped: boolean;
  lastKnocked: { seq: number; id: KnockPropId; x: number; z: number };
  catBatTrigger: { pending: boolean; id: KnockPropId; impulseX: number; impulseZ: number };
}

export function createKnockedPropsShared(): KnockedPropsSharedState {
  return {
    props: [
      {
        id: 'pot',
        label: 'terracotta pot',
        homeX: 1.72,
        homeZ: -0.32,
        homeYaw: 0.4,
        x: 1.72,
        z: -0.32,
        vx: 0,
        vz: 0,
        yaw: 0.4,
        tiltAngle: 0,
        tiltVel: 0,
        dirX: -0.7,
        dirZ: 0.7,
        radius: 0.13,
        height: 0.24,
        tipped: false,
        recovering: false,
        cooldown: 0,
      },
      {
        id: 'can',
        label: 'watering can',
        homeX: 1.98,
        homeZ: -0.05,
        homeYaw: -2.3,
        x: 1.98,
        z: -0.05,
        vx: 0,
        vz: 0,
        yaw: -2.3,
        tiltAngle: 0,
        tiltVel: 0,
        dirX: -0.8,
        dirZ: 0.5,
        radius: 0.16,
        height: 0.28,
        tipped: false,
        recovering: false,
        cooldown: 0,
      },
      {
        id: 'bucket',
        label: 'potting bucket',
        homeX: 1.84,
        homeZ: -0.78,
        homeYaw: 0.9,
        x: 1.84,
        z: -0.78,
        vx: 0,
        vz: 0,
        yaw: 0.9,
        tiltAngle: 0,
        tiltVel: 0,
        dirX: -0.6,
        dirZ: -0.7,
        radius: 0.13,
        height: 0.22,
        tipped: false,
        recovering: false,
        cooldown: 0,
      },
    ],
    anyTipped: false,
    lastKnocked: { seq: 0, id: 'pot', x: 1.72, z: -0.32 },
    catBatTrigger: { pending: false, id: 'pot', impulseX: -0.7, impulseZ: 0.7 },
  };
}

function clampPropPosition(p: KnockablePropRuntime): void {
  p.x = THREE.MathUtils.clamp(p.x, 1.32, 2.95);
  p.z = THREE.MathUtils.clamp(p.z, -1.65, 1.45);
  if (getSoilBedWeight(p.x, p.z) > 0.34) {
    const dx = p.x - 0.8;
    const dz = p.z - 0.08;
    const d = Math.hypot(dx, dz) || 0.001;
    p.x = 0.8 + (dx / d) * 1.1;
    p.z = 0.08 + (dz / d) * 1.1;
  }
}

interface SpillParticle {
  active: boolean;
  isWater: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

function buildPotGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.002, 0),
    new THREE.Vector2(0.08, 0),
    new THREE.Vector2(0.11, 0.17),
    new THREE.Vector2(0.125, 0.18),
    new THREE.Vector2(0.125, 0.22),
    new THREE.Vector2(0.105, 0.22),
    new THREE.Vector2(0.098, 0.17),
    new THREE.Vector2(0.002, 0.16),
  ];
  const g = new THREE.LatheGeometry(pts, 18);
  g.computeVertexNormals();
  return g;
}

function buildBucketGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.002, 0),
    new THREE.Vector2(0.085, 0),
    new THREE.Vector2(0.115, 0.21),
    new THREE.Vector2(0.105, 0.21),
    new THREE.Vector2(0.08, 0.02),
    new THREE.Vector2(0.002, 0.02),
  ];
  const g = new THREE.LatheGeometry(pts, 16);
  g.computeVertexNormals();
  return g;
}

function WateringCanModel() {
  const { scene } = useGLTF('/assets/models/watering_can_metal_01/watering_can_metal_01_1k.gltf');
  const clone = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [scene]);
  return <primitive object={clone} scale={1.32} />;
}

export function KnockableProps({
  sharedRef,
  toyStateRef,
  wetnessRef,
  resetPropsSignal,
  paused,
  onWaterGarden,
  onPropStateChange,
  onDiscover,
}: {
  sharedRef: React.MutableRefObject<KnockedPropsSharedState>;
  toyStateRef: React.MutableRefObject<ToyState>;
  wetnessRef: React.MutableRefObject<number>;
  resetPropsSignal: number;
  paused: boolean;
  onWaterGarden: () => void;
  onPropStateChange?: (anyTipped: boolean) => void;
  onDiscover?: (msg: string) => void;
}) {
  const groupRefs = useRef<Array<THREE.Group | null>>([null, null, null]);
  const soilSpillRef = useRef<THREE.InstancedMesh>(null!);
  const waterSpillRef = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const scratchAxis = useMemo(() => new THREE.Vector3(), []);
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);
  const lastResetRef = useRef(resetPropsSignal);
  const lastAnyTippedRef = useRef(false);

  const spills = useMemo<SpillParticle[]>(
    () =>
      Array.from({ length: 48 }, () => ({
        active: false,
        isWater: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
      })),
    []
  );
  const spillCursorRef = useRef(0);

  const geos = useMemo(
    () => ({
      pot: buildPotGeo(),
      bucket: buildBucketGeo(),
      soilDisc: new THREE.CylinderGeometry(0.095, 0.085, 0.03, 12),
      leafSprig: new THREE.ConeGeometry(0.025, 0.11, 5),
      band: new THREE.TorusGeometry(0.104, 0.006, 6, 18),
      soilPuff: new THREE.DodecahedronGeometry(0.016, 0),
      waterDrop: new THREE.SphereGeometry(0.01, 5, 4),
    }),
    []
  );

  const mats = useMemo(
    () => ({
      terracotta: new THREE.MeshStandardMaterial({ color: '#b4623f', roughness: 0.78 }),
      soil: new THREE.MeshStandardMaterial({ color: '#3b2919', roughness: 0.95 }),
      herb: new THREE.MeshStandardMaterial({ color: '#456a2c', roughness: 0.72 }),
      cedar: new THREE.MeshStandardMaterial({ color: '#7d5a3b', roughness: 0.82 }),
      iron: new THREE.MeshStandardMaterial({ color: '#3b4248', roughness: 0.45, metalness: 0.7 }),
      water: new THREE.MeshStandardMaterial({ color: '#dff2ff', transparent: true, opacity: 0.8 }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [geos, mats]);

  // Reset all props gently if requested from UI
  useEffect(() => {
    if (resetPropsSignal !== lastResetRef.current) {
      lastResetRef.current = resetPropsSignal;
      for (const p of sharedRef.current.props) {
        if (p.tipped || Math.hypot(p.x - p.homeX, p.z - p.homeZ) > 0.05) {
          p.recovering = true;
          p.cooldown = 1.0;
        }
      }
    }
  }, [resetPropsSignal, sharedRef]);

  const emitSpillBurst = (x: number, y: number, z: number, dirX: number, dirZ: number, isWater: boolean) => {
    for (let i = 0; i < 14; i++) {
      const sp = spills[spillCursorRef.current];
      spillCursorRef.current = (spillCursorRef.current + 1) % spills.length;
      sp.active = true;
      sp.isWater = isWater;
      sp.life = 0;
      const spreadA = Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 1.1;
      const spd = 0.4 + Math.random() * 0.55;
      sp.pos.set(x + dirX * 0.08, y + 0.12, z + dirZ * 0.08);
      sp.vel.set(Math.cos(spreadA) * spd, 0.35 + Math.random() * 0.45, Math.sin(spreadA) * spd);
    }
  };

  const applyKnockImpulse = (p: KnockablePropRuntime, ix: number, iz: number, speedMag: number) => {
    if (p.cooldown > 0 || p.tipped || p.recovering) return;
    const len = Math.hypot(ix, iz) || 1;
    p.dirX = ix / len;
    p.dirZ = iz / len;
    p.tiltVel += Math.max(2.6, speedMag * 2.4);
    p.vx += p.dirX * Math.min(1.4, speedMag * 0.55);
    p.vz += p.dirZ * Math.min(1.4, speedMag * 0.55);
    p.cooldown = 0.65;
  };

  useFrame((_, dt) => {
    const safeDt = Math.min(dt, 0.05);
    const shared = sharedRef.current;
    const toy = toyStateRef.current;

    // 1. Check pending cat bat impulse
    if (shared.catBatTrigger.pending) {
      shared.catBatTrigger.pending = false;
      const targetProp = shared.props.find((pr) => pr.id === shared.catBatTrigger.id);
      if (targetProp) {
        applyKnockImpulse(
          targetProp,
          shared.catBatTrigger.impulseX,
          shared.catBatTrigger.impulseZ,
          1.45
        );
      }
    }

    let anyTippedNow = false;

    for (let i = 0; i < shared.props.length; i++) {
      const p = shared.props[i];
      if (!paused) {
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - safeDt);

        // Collision with tossed/rolling yarn ball or fast feather wand flick
        if (p.cooldown <= 0 && !p.tipped && !p.recovering) {
          if (toy.ballActive && toy.ballVel.length() > 0.22) {
            const dist = Math.hypot(toy.ballPos.x - p.x, toy.ballPos.z - p.z);
            if (dist < p.radius + BALL_RADIUS + 0.1) {
              applyKnockImpulse(p, toy.ballVel.x, toy.ballVel.z, Math.max(1.2, toy.ballVel.length()));
              toy.ballVel.x *= -0.35;
              toy.ballVel.z *= -0.35;
            }
          } else if (toy.featherActive && toy.featherVel.length() > 0.65) {
            const dist = Math.hypot(toy.featherPos.x - p.x, toy.featherPos.z - p.z);
            if (dist < p.radius + 0.22 && Math.abs(toy.featherPos.y - getTerrainHeight(p.x, p.z)) < 0.72) {
              applyKnockImpulse(p, toy.featherVel.x, toy.featherVel.z, Math.max(1.3, toy.featherVel.length()));
            }
          }
        }

        if (p.recovering) {
          p.tiltAngle = THREE.MathUtils.lerp(p.tiltAngle, 0, safeDt * 7);
          p.x = THREE.MathUtils.lerp(p.x, p.homeX, safeDt * 5);
          p.z = THREE.MathUtils.lerp(p.z, p.homeZ, safeDt * 5);
          p.vx = 0;
          p.vz = 0;
          p.tiltVel = 0;
          if (p.tiltAngle < 0.03 && Math.hypot(p.x - p.homeX, p.z - p.homeZ) < 0.03) {
            p.tiltAngle = 0;
            p.x = p.homeX;
            p.z = p.homeZ;
            p.tipped = false;
            p.recovering = false;
          }
        } else if (!p.tipped) {
          if (p.tiltAngle < 0.38) {
            // Upright angular spring wobble + damping
            const torque = -p.tiltAngle * 28 - p.tiltVel * 5.2;
            p.tiltVel += torque * safeDt;
            p.tiltAngle = Math.max(0, p.tiltAngle + p.tiltVel * safeDt);
          } else {
            // Crossed tipping threshold -> tip all the way over
            p.tiltVel += 9.5 * safeDt;
            p.tiltAngle += p.tiltVel * safeDt;
            if (p.tiltAngle >= 1.46) {
              p.tiltAngle = 1.46;
              p.tiltVel = 0;
              p.tipped = true;
              p.cooldown = 1.6;
              shared.lastKnocked.seq += 1;
              shared.lastKnocked.id = p.id;
              shared.lastKnocked.x = p.x;
              shared.lastKnocked.z = p.z;

              const gy = getTerrainHeight(p.x, p.z);
              if (p.id === 'pot') {
                emitSpillBurst(p.x, gy, p.z, p.dirX, p.dirZ, false);
                onDiscover?.('The terracotta pot tipped onto the path with a soft spill of soil.');
              } else if (p.id === 'can') {
                emitSpillBurst(p.x, gy, p.z, p.dirX, p.dirZ, true);
                wetnessRef.current = Math.min(1, wetnessRef.current + 0.55);
                onDiscover?.('The metal watering can knocked over and splashed cool water onto the lawn.');
              } else {
                onDiscover?.('The small potting bucket tumbled across the gravel edge.');
              }
            }
          }
          p.x += p.vx * safeDt;
          p.z += p.vz * safeDt;
          p.vx *= Math.exp(-5 * safeDt);
          p.vz *= Math.exp(-5 * safeDt);
          clampPropPosition(p);
        } else {
          // Settled / rolling slightly on side
          p.x += p.vx * safeDt;
          p.z += p.vz * safeDt;
          p.vx *= Math.exp(-3.6 * safeDt);
          p.vz *= Math.exp(-3.6 * safeDt);
          clampPropPosition(p);
        }
      }

      if (p.tipped && !p.recovering) anyTippedNow = true;

      const grp = groupRefs.current[i];
      if (grp) {
        const gy = getTerrainHeight(p.x, p.z);
        // Keep base flush on terrain while tipping onto cylindrical radius
        const sideLift = Math.sin(p.tiltAngle) * (p.radius * 0.72);
        grp.position.set(p.x, gy + sideLift, p.z);

        // Rotate smoothly around perpendicular horizontal tip axis
        scratchAxis.set(-p.dirZ, 0, p.dirX).normalize();
        scratchQuat.setFromAxisAngle(scratchAxis, p.tiltAngle);
        grp.quaternion.copy(scratchQuat);
        grp.rotateY(p.yaw);
      }
    }

    shared.anyTipped = anyTippedNow;
    if (anyTippedNow !== lastAnyTippedRef.current) {
      lastAnyTippedRef.current = anyTippedNow;
      onPropStateChange?.(anyTippedNow);
    }

    // Update spill particles (soil crumbs & water splashes)
    let soilVis = 0;
    let waterVis = 0;
    const soilM = soilSpillRef.current;
    const waterM = waterSpillRef.current;

    for (let i = 0; i < spills.length; i++) {
      const sp = spills[i];
      if (!sp.active) continue;
      if (!paused) {
        sp.life += safeDt;
        sp.vel.y -= 5.8 * safeDt;
        sp.pos.addScaledVector(sp.vel, safeDt);
        const gy = getTerrainHeight(sp.pos.x, sp.pos.z) + 0.008;
        if (sp.pos.y <= gy) {
          sp.pos.y = gy;
          sp.vel.set(0, 0, 0);
        }
        if (sp.life > (sp.isWater ? 1.4 : 4.5)) {
          sp.active = false;
          continue;
        }
      }
      dummy.position.copy(sp.pos);
      const fade = sp.isWater ? 1 - sp.life / 1.4 : Math.min(1, 4.5 - sp.life);
      dummy.scale.setScalar(Math.max(0.1, fade));
      dummy.updateMatrix();
      if (sp.isWater && waterM) {
        waterM.setMatrixAt(waterVis++, dummy.matrix);
      } else if (!sp.isWater && soilM) {
        soilM.setMatrixAt(soilVis++, dummy.matrix);
      }
    }
    if (soilM) {
      soilM.count = soilVis;
      if (soilVis > 0) soilM.instanceMatrix.needsUpdate = true;
    }
    if (waterM) {
      waterM.count = waterVis;
      if (waterVis > 0) waterM.instanceMatrix.needsUpdate = true;
    }
  });

  const handlePropClick = (idx: number) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    const p = sharedRef.current.props[idx];
    if (!p) return;
    if (p.tipped || p.tiltAngle > 0.25) {
      p.recovering = true;
      p.cooldown = 1.0;
      onDiscover?.(`You set the ${p.label} back upright.`);
    } else if (p.id === 'can') {
      onWaterGarden();
    } else {
      // Gentle playful tap wobbles upright pot/bucket slightly
      p.tiltVel += 1.4;
    }
  };

  return (
    <>
      {/* 0: Terracotta Flowerpot + rosemary herb */}
      <group
        ref={(el) => {
          groupRefs.current[0] = el;
        }}
        onClick={handlePropClick(0)}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      >
        <mesh geometry={geos.pot} material={mats.terracotta} castShadow receiveShadow />
        <mesh geometry={geos.soilDisc} material={mats.soil} position={[0, 0.165, 0]} />
        {[0, 1, 2, 3].map((k) => {
          const a = (k * Math.PI) / 2 + 0.3;
          return (
            <mesh
              key={k}
              geometry={geos.leafSprig}
              material={mats.herb}
              position={[Math.cos(a) * 0.04, 0.22, Math.sin(a) * 0.04]}
              rotation={[Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35]}
              castShadow
            />
          );
        })}
      </group>

      {/* 1: Galvanized Metal Watering Can */}
      <group
        ref={(el) => {
          groupRefs.current[1] = el;
        }}
        onClick={handlePropClick(1)}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      >
        <Suspense fallback={null}>
          <WateringCanModel />
        </Suspense>
      </group>

      {/* 2: Small Cedar & Iron Potting Bucket */}
      <group
        ref={(el) => {
          groupRefs.current[2] = el;
        }}
        onClick={handlePropClick(2)}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      >
        <mesh geometry={geos.bucket} material={mats.cedar} castShadow receiveShadow />
        <mesh geometry={geos.band} material={mats.iron} position={[0, 0.055, 0]} rotation={[Math.PI / 2, 0, 0]} scale={0.9} />
        <mesh geometry={geos.band} material={mats.iron} position={[0, 0.17, 0]} rotation={[Math.PI / 2, 0, 0]} scale={1.04} />
        <mesh geometry={geos.band} material={mats.iron} position={[0, 0.21, 0]} rotation={[0.5, 0, 0]} scale={[1.05, 1.05, 1]} />
      </group>

      {/* Pooled Spill Effects */}
      <instancedMesh ref={soilSpillRef} args={[geos.soilPuff, mats.soil, 48]} frustumCulled={false} />
      <instancedMesh ref={waterSpillRef} args={[geos.waterDrop, mats.water, 48]} frustumCulled={false} />
    </>
  );
}
