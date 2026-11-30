import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getTerrainHeight } from './terrainHeight';
import type { SharedInputChannel } from './InputIntents';

export function HandRing({
  inputChannelRef,
}: {
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
}) {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null!);
  const outerMatRef = useRef<THREE.MeshBasicMaterial>(null!);
  const innerMatRef = useRef<THREE.MeshBasicMaterial>(null!);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const scratchNdc = useMemo(() => new THREE.Vector2(), []);
  const scratchHit = useMemo(() => new THREE.Vector3(), []);
  const smoothPos = useMemo(() => new THREE.Vector3(0.45, 1.0, 0.25), []);
  const initializedRef = useRef(false);

  const geos = useMemo(
    () => ({
      outer: new THREE.RingGeometry(0.068, 0.086, 32),
      inner: new THREE.CircleGeometry(0.022, 20),
    }),
    []
  );

  useEffect(() => {
    return () => {
      geos.outer.dispose();
      geos.inner.dispose();
    };
  }, [geos]);

  useFrame(({ clock }) => {
    const ch = inputChannelRef.current;
    const grp = groupRef.current;
    if (!grp) return;

    if (!ch.handActive) {
      grp.visible = false;
      initializedRef.current = false;
      return;
    }

    // Raycast mirrored camera-view NDC onto a hover surface floating above terrain (~0.75m hover)
    scratchNdc.set(ch.handNdcX, ch.handNdcY);
    raycaster.setFromCamera(scratchNdc, camera);
    const dirY = raycaster.ray.direction.y;

    let wx = ch.handWorldX;
    let wy = ch.handWorldY;
    let wz = ch.handWorldZ;

    if (dirY < -0.025) {
      let t = (0.78 - raycaster.ray.origin.y) / dirY;
      for (let step = 0; step < 2; step++) {
        scratchHit.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, Math.max(0.4, Math.min(12, t)));
        const hoverY = getTerrainHeight(scratchHit.x, scratchHit.z) + 0.58;
        t = (hoverY - raycaster.ray.origin.y) / dirY;
      }
      t = Math.max(0.6, Math.min(10.5, t));
      scratchHit.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, t);
      wx = THREE.MathUtils.clamp(scratchHit.x, -4.5, 4.5);
      wz = THREE.MathUtils.clamp(scratchHit.z, -5.2, 4.0);
      wy = getTerrainHeight(wx, wz) + (ch.handPinching ? 0.42 : ch.handGesture === 'point' ? 0.52 : 0.72);
    } else {
      scratchHit.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 3.2);
      wx = THREE.MathUtils.clamp(scratchHit.x, -4.5, 4.5);
      wz = THREE.MathUtils.clamp(scratchHit.z, -5.2, 4.0);
      wy = Math.max(getTerrainHeight(wx, wz) + 0.35, scratchHit.y);
    }

    ch.handWorldX = wx;
    ch.handWorldY = wy;
    ch.handWorldZ = wz;
    ch.cursorWorldX = wx;
    ch.cursorWorldY = wy;
    ch.cursorWorldZ = wz;
    ch.cursorActive = true;

    if (!initializedRef.current) {
      smoothPos.set(wx, wy, wz);
      initializedRef.current = true;
    } else {
      smoothPos.lerp(scratchHit.set(wx, wy, wz), 0.35);
    }

    grp.visible = true;
    grp.position.copy(smoothPos);
    grp.quaternion.copy(camera.quaternion);

    const pulse = 1 + Math.sin(clock.elapsedTime * 5.2) * 0.05;
    const pinchScale = ch.handPinching ? 0.72 : ch.handIndexSteady ? 0.9 : 1.05;
    grp.scale.setScalar(pulse * pinchScale);

    if (outerMatRef.current && innerMatRef.current) {
      if (ch.handPinching) {
        outerMatRef.current.color.set('#ffe08c');
        innerMatRef.current.color.set('#fff6d2');
      } else if (ch.handIndexSteady) {
        outerMatRef.current.color.set('#b8efc2');
        innerMatRef.current.color.set('#e5ffea');
      } else {
        outerMatRef.current.color.set('#f4f2db');
        innerMatRef.current.color.set('#fffbe8');
      }
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      <mesh geometry={geos.outer}>
        <meshBasicMaterial
          ref={outerMatRef}
          color="#f4f2db"
          transparent
          opacity={0.86}
          depthTest={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={geos.inner}>
        <meshBasicMaterial
          ref={innerMatRef}
          color="#fffbe8"
          transparent
          opacity={0.78}
          depthTest={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}
