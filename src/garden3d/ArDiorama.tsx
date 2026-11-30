import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { LILY_PLACEMENTS } from './gardenLayout';
import type { SavedPlantedLily } from '../utils/storage';
import type { WindSystem } from './WindSystem';

interface ArDioramaProps {
  wind: WindSystem;
  plantedLilies: SavedPlantedLily[];
  placed: boolean;
  anchorMatrix: THREE.Matrix4;
  scaleRef: React.MutableRefObject<number>;
  yawRef: React.MutableRefObject<number>;
  lightDirRef: React.MutableRefObject<THREE.Vector3>;
  lightIntensityRef: React.MutableRefObject<number>;
}

const AR_GRASS_COUNT = 240;
const AR_MOTES_COUNT = 16;

export const ArDiorama: React.FC<ArDioramaProps> = ({
  wind,
  plantedLilies,
  placed,
  anchorMatrix,
  scaleRef,
  yawRef,
  lightDirRef,
  lightIntensityRef,
}) => {
  const rootRef = useRef<THREE.Group>(null!);
  const dirLightRef = useRef<THREE.DirectionalLight>(null!);
  const grassRef = useRef<THREE.InstancedMesh>(null!);
  const butterflyRef = useRef<THREE.Group>(null!);
  const leftWingRef = useRef<THREE.Mesh>(null!);
  const rightWingRef = useRef<THREE.Mesh>(null!);
  const motesRef = useRef<THREE.InstancedMesh>(null!);

  const grassSeeds = useMemo(() => {
    const items: Array<{ x: number; z: number; rotY: number; h: number; phase: number }> = [];
    let s = 1091;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < AR_GRASS_COUNT; i++) {
      const r = 0.03 + Math.sqrt(rnd()) * 0.125;
      const a = rnd() * Math.PI * 2;
      items.push({
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        rotY: rnd() * Math.PI * 2,
        h: 0.72 + rnd() * 0.65,
        phase: rnd() * Math.PI * 2,
      });
    }
    return items;
  }, []);

  const moteSeeds = useMemo(
    () =>
      Array.from({ length: AR_MOTES_COUNT }, (_, i) => ({
        angle: (i / AR_MOTES_COUNT) * Math.PI * 2,
        r: 0.03 + (i % 5) * 0.022,
        y: 0.03 + (i % 4) * 0.028,
        spd: 0.4 + (i % 3) * 0.18,
      })),
    []
  );

  const geos = useMemo(() => {
    const mound = new THREE.CylinderGeometry(0.145, 0.155, 0.022, 32);
    const rim = new THREE.TorusGeometry(0.15, 0.008, 8, 36);
    rim.rotateX(Math.PI / 2);
    const blade = new THREE.ConeGeometry(0.0032, 0.036, 3);
    blade.translate(0, 0.018, 0);
    const stem = new THREE.CylinderGeometry(0.0018, 0.0024, 0.075, 6);
    stem.translate(0, 0.0375, 0);
    const petal = new THREE.ConeGeometry(0.009, 0.024, 5);
    petal.rotateX(Math.PI * 0.34);
    petal.translate(0, 0, 0.01);
    const wing = new THREE.PlaneGeometry(0.014, 0.018);
    wing.translate(0.007, 0, 0);
    const mote = new THREE.SphereGeometry(0.0022, 6, 5);
    const shadowPlane = new THREE.CircleGeometry(0.28, 32);
    shadowPlane.rotateX(-Math.PI / 2);
    return { mound, rim, blade, stem, petal, wing, mote, shadowPlane };
  }, []);

  const mats = useMemo(
    () => ({
      soil: new THREE.MeshStandardMaterial({ color: '#3b3224', roughness: 0.94 }),
      stone: new THREE.MeshStandardMaterial({ color: '#6b6d63', roughness: 0.88 }),
      grass: new THREE.MeshStandardMaterial({ color: '#456a2c', roughness: 0.8 }),
      stem: new THREE.MeshStandardMaterial({ color: '#3b6425', roughness: 0.72 }),
      petal: new THREE.MeshStandardMaterial({
        color: '#fdf9ee',
        emissive: '#352c16',
        emissiveIntensity: 0.25,
        roughness: 0.35,
      }),
      center: new THREE.MeshStandardMaterial({ color: '#d89a2b', roughness: 0.5 }),
      wing: new THREE.MeshStandardMaterial({
        color: '#1b8ce8',
        emissive: '#083a75',
        emissiveIntensity: 0.45,
        side: THREE.DoubleSide,
      }),
      mote: new THREE.MeshStandardMaterial({
        color: '#ffeaa8',
        emissive: '#ffd168',
        emissiveIntensity: 1.5,
      }),
      shadow: new THREE.ShadowMaterial({ opacity: 0.34 }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [geos, mats]);

  // Combine built-in centerpiece lilies + first 6 user planted lilies in normalized 30cm radius
  const miniLilies = useMemo(() => {
    const base = LILY_PLACEMENTS.slice(0, 5).map((l) => ({
      x: THREE.MathUtils.clamp((l.x - 0.72) * 0.085, -0.1, 0.1),
      z: THREE.MathUtils.clamp((l.z - 0.05) * 0.085, -0.1, 0.1),
      scale: l.scale * 0.85,
      open: l.initialBloom > 0.35,
    }));
    const user = plantedLilies.slice(0, 6).map((p) => ({
      x: THREE.MathUtils.clamp(p.x * 0.036, -0.11, 0.11),
      z: THREE.MathUtils.clamp(p.z * 0.036, -0.11, 0.11),
      scale: p.scale * 0.82,
      open: p.open,
    }));
    return [...base, ...user];
  }, [plantedLilies]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const posScratch = useMemo(() => new THREE.Vector3(), []);
  const quatScratch = useMemo(() => new THREE.Quaternion(), []);
  const scaleScratch = useMemo(() => new THREE.Vector3(), []);
  const yawQuatScratch = useMemo(() => new THREE.Quaternion(), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame(({ clock }) => {
    if (!rootRef.current) return;
    rootRef.current.visible = placed;
    if (!placed) return;

    anchorMatrix.decompose(posScratch, quatScratch, scaleScratch);
    yawQuatScratch.setFromAxisAngle(upAxis, yawRef.current);
    quatScratch.multiply(yawQuatScratch);
    rootRef.current.position.copy(posScratch);
    rootRef.current.quaternion.copy(quatScratch);
    rootRef.current.scale.setScalar(scaleRef.current);

    if (dirLightRef.current) {
      dirLightRef.current.position.copy(lightDirRef.current).multiplyScalar(1.4);
      dirLightRef.current.intensity = THREE.MathUtils.clamp(lightIntensityRef.current, 0.6, 3.2);
    }

    const t = clock.elapsedTime;
    const w = wind.sample(0) * 0.18;

    const gMesh = grassRef.current;
    if (gMesh) {
      for (let i = 0; i < grassSeeds.length; i++) {
        const g = grassSeeds[i];
        dummy.position.set(g.x, 0.011, g.z);
        dummy.rotation.set(
          Math.sin(t * 2.1 + g.phase) * 0.08 + w,
          g.rotY,
          Math.cos(t * 1.8 + g.phase) * 0.06
        );
        dummy.scale.set(1, g.h, 1);
        dummy.updateMatrix();
        gMesh.setMatrixAt(i, dummy.matrix);
      }
      gMesh.instanceMatrix.needsUpdate = true;
    }

    if (butterflyRef.current) {
      const a = t * 0.85;
      butterflyRef.current.position.set(
        Math.cos(a) * 0.072,
        0.092 + Math.sin(t * 2.2) * 0.014,
        Math.sin(a * 1.3) * 0.064
      );
      butterflyRef.current.rotation.y = -a + Math.PI * 0.5;
      const flap = Math.sin(t * 16) * 0.72;
      if (leftWingRef.current) leftWingRef.current.rotation.z = flap;
      if (rightWingRef.current) rightWingRef.current.rotation.z = -flap + Math.PI;
    }

    const mMesh = motesRef.current;
    if (mMesh) {
      for (let i = 0; i < moteSeeds.length; i++) {
        const m = moteSeeds[i];
        const a = m.angle + t * m.spd;
        dummy.position.set(
          Math.cos(a) * m.r,
          m.y + Math.sin(t * 1.4 + i) * 0.014,
          Math.sin(a) * m.r
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.8 + 0.35 * Math.sin(t * 2.5 + i));
        dummy.updateMatrix();
        mMesh.setMatrixAt(i, dummy.matrix);
      }
      mMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={rootRef} visible={false}>
      <ambientLight intensity={0.62} color="#fff3dc" />
      <directionalLight
        ref={dirLightRef}
        position={[0.8, 1.4, 0.7]}
        intensity={1.9}
        color="#ffe8c4"
        castShadow
        shadow-mapSize={[512, 512]}
        shadow-camera-near={0.1}
        shadow-camera-far={4}
        shadow-camera-left={-0.35}
        shadow-camera-right={0.35}
        shadow-camera-top={0.35}
        shadow-camera-bottom={-0.35}
      />

      {/* Contact shadow catcher on real physical tabletop */}
      <mesh geometry={geos.shadowPlane} material={mats.shadow} receiveShadow position={[0, 0.001, 0]} />

      {/* Circular 30cm garden soil slice & mossy stone curb */}
      <mesh geometry={geos.mound} material={mats.soil} castShadow receiveShadow position={[0, 0.011, 0]} />
      <mesh geometry={geos.rim} material={mats.stone} castShadow receiveShadow position={[0, 0.01, 0]} />

      {/* Low-density AR grass slice */}
      <instancedMesh ref={grassRef} args={[geos.blade, mats.grass, AR_GRASS_COUNT]} castShadow />

      {/* Centerpiece & planted miniature lilies */}
      {miniLilies.map((l, idx) => (
        <group key={idx} position={[l.x, 0.018, l.z]} scale={l.scale}>
          <mesh geometry={geos.stem} material={mats.stem} castShadow />
          <group position={[0, 0.075, 0]} rotation={[0.42, idx * 1.1, 0]}>
            {l.open ? (
              <>
                {[0, 1, 2, 3, 4, 5].map((pIdx) => (
                  <group key={pIdx} rotation={[0, (pIdx * Math.PI * 2) / 6, 0]}>
                    <mesh geometry={geos.petal} material={mats.petal} castShadow />
                  </group>
                ))}
                <mesh position={[0, 0.007, 0]}>
                  <sphereGeometry args={[0.004, 6, 5]} />
                  <primitive object={mats.center} attach="material" />
                </mesh>
              </>
            ) : (
              <mesh position={[0, 0.01, 0]}>
                <coneGeometry args={[0.006, 0.022, 6]} />
                <primitive object={mats.stem} attach="material" />
              </mesh>
            )}
          </group>
        </group>
      ))}

      {/* Miniature butterfly & golden motes */}
      <group ref={butterflyRef}>
        <mesh ref={leftWingRef} geometry={geos.wing} material={mats.wing} />
        <mesh ref={rightWingRef} geometry={geos.wing} material={mats.wing} />
      </group>
      <instancedMesh ref={motesRef} args={[geos.mote, mats.mote, AR_MOTES_COUNT]} />
    </group>
  );
};

export default ArDiorama;
