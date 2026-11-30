import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getTerrainHeight } from './terrainHeight';

interface Props {
  wateringPulse: number;
  rainEnabled: boolean;
  wetnessRef: React.MutableRefObject<number>;
  paused: boolean;
}

/**
 * Watering-can shower droplets & optional gentle late-afternoon garden rain
 * that darken the soil beds and leave glistening dew drops on lily petals.
 */
export function WeatherAndWater({
  wateringPulse,
  rainEnabled,
  wetnessRef,
  paused,
}: Props) {
  const waterMeshRef = useRef<THREE.InstancedMesh>(null!);
  const rainMeshRef = useRef<THREE.InstancedMesh>(null!);
  const activeShowerRef = useRef(0);
  const lastPulseRef = useRef(wateringPulse);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  if (wateringPulse !== lastPulseRef.current) {
    lastPulseRef.current = wateringPulse;
    activeShowerRef.current = 2.6;
  }

  const waterDrops = useMemo(
    () =>
      Array.from({ length: 64 }, (_, i) => ({
        pos: new THREE.Vector3(
          0.75 + (Math.random() - 0.5) * 1.15,
          1.45 + (i % 8) * 0.14,
          0.1 + (Math.random() - 0.5) * 0.9
        ),
        vy: -1.4 - Math.random() * 0.6,
      })),
    []
  );

  const rainDrops = useMemo(
    () =>
      Array.from({ length: 120 }, () => ({
        pos: new THREE.Vector3(
          (Math.random() - 0.4) * 7.5,
          0.2 + Math.random() * 3.8,
          (Math.random() - 0.45) * 6.5
        ),
        vy: -3.2 - Math.random() * 0.8,
      })),
    []
  );

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);

    // Update soil wetness & dew persistence
    if (activeShowerRef.current > 0) {
      activeShowerRef.current = Math.max(0, activeShowerRef.current - safeDt);
      wetnessRef.current = Math.min(1, wetnessRef.current + safeDt * 0.55);
    } else if (rainEnabled) {
      wetnessRef.current = Math.min(0.85, wetnessRef.current + safeDt * 0.12);
    } else {
      wetnessRef.current = Math.max(0, wetnessRef.current - safeDt * 0.028);
    }

    // Watering droplets
    if (waterMeshRef.current) {
      const show = activeShowerRef.current > 0;
      waterMeshRef.current.visible = show;
      if (show) {
        for (let i = 0; i < waterDrops.length; i++) {
          const d = waterDrops[i];
          d.pos.y += d.vy * safeDt;
          const gy = getTerrainHeight(d.pos.x, d.pos.z);
          if (d.pos.y < gy) {
            d.pos.set(
              0.75 + (Math.random() - 0.5) * 1.25,
              1.65 + Math.random() * 0.45,
              0.1 + (Math.random() - 0.5) * 0.95
            );
          }
          dummy.position.copy(d.pos);
          dummy.scale.set(0.6, 2.2, 0.6);
          dummy.updateMatrix();
          waterMeshRef.current.setMatrixAt(i, dummy.matrix);
        }
        waterMeshRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // Gentle rain droplets
    if (rainMeshRef.current) {
      rainMeshRef.current.visible = rainEnabled;
      if (rainEnabled) {
        for (let i = 0; i < rainDrops.length; i++) {
          const r = rainDrops[i];
          r.pos.y += r.vy * safeDt;
          r.pos.x += 0.25 * safeDt;
          if (r.pos.y < 0) {
            r.pos.set(
              (Math.random() - 0.4) * 7.5,
              3.4 + Math.random() * 0.8,
              (Math.random() - 0.45) * 6.5
            );
          }
          dummy.position.copy(r.pos);
          dummy.scale.set(0.35, 3.6, 0.35);
          dummy.updateMatrix();
          rainMeshRef.current.setMatrixAt(i, dummy.matrix);
        }
        rainMeshRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <>
      <instancedMesh
        ref={waterMeshRef}
        args={[undefined, undefined, waterDrops.length]}
        visible={false}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.008, 4, 4]} />
        <meshStandardMaterial color="#e8f6ff" transparent opacity={0.75} roughness={0.1} />
      </instancedMesh>

      <instancedMesh
        ref={rainMeshRef}
        args={[undefined, undefined, rainDrops.length]}
        visible={false}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.003, 0.003, 0.055, 4]} />
        <meshStandardMaterial color="#ddeaf4" transparent opacity={0.42} roughness={0.2} />
      </instancedMesh>
    </>
  );
}
