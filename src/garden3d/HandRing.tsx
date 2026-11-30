import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getTerrainHeight } from './terrainHeight';
import { pushIntentEvent } from './InputIntents';
import type { SharedInputChannel } from './InputIntents';

interface R3fInteractiveInstance {
  handlers?: {
    onClick?: (event: unknown) => void;
  };
}

type InteractiveObject = THREE.Object3D & {
  __r3f?: R3fInteractiveInstance;
};

export function HandRing({
  inputChannelRef,
}: {
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
}) {
  const { camera, scene } = useThree();
  const groupRef = useRef<THREE.Group>(null!);
  const outerMatRef = useRef<THREE.MeshBasicMaterial>(null!);
  const innerMatRef = useRef<THREE.MeshBasicMaterial>(null!);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const scratchNdc = useMemo(() => new THREE.Vector2(), []);
  const scratchHit = useMemo(() => new THREE.Vector3(), []);
  const smoothPos = useMemo(() => new THREE.Vector3(0.45, 1.0, 0.25), []);
  const initializedRef = useRef(false);

  const activateExactTarget = (ndc: THREE.Vector2): boolean => {
    raycaster.setFromCamera(ndc, camera);
    const intersections = raycaster.intersectObjects(scene.children, true);

    for (const hit of intersections) {
      let target: InteractiveObject | null = hit.object as InteractiveObject;
      while (target) {
        const handler = target.__r3f?.handlers?.onClick;
        if (handler) {
          const nativeEvent = new PointerEvent('click', {
            bubbles: true,
            pointerId: 99001,
            pointerType: 'pen',
            isPrimary: true,
          });
          handler({
            ...hit,
            camera,
            delta: 0,
            eventObject: target,
            intersections,
            nativeEvent,
            object: hit.object,
            pointer: ndc,
            ray: raycaster.ray,
            stopPropagation: () => {},
            unprojectedPoint: hit.point,
          });
          return true;
        }
        target = target.parent as InteractiveObject | null;
      }
    }
    return false;
  };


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

  useFrame(({ clock }, dt) => {
    const ch = inputChannelRef.current;
    const grp = groupRef.current;
    if (!grp) return;

    if (!ch.handActive || !Number.isFinite(ch.handNdcX) || !Number.isFinite(ch.handNdcY)) {
      grp.visible = false;
      initializedRef.current = false;
      return;
    }

    // Raycast mirrored camera-view NDC onto a hover surface floating above terrain (~0.75m hover)
    const prediction = Math.min(0.08, Math.max(0, (performance.now() - ch.handSampleTs) / 1000));
    scratchNdc.set(
      THREE.MathUtils.clamp(ch.handNdcX + ch.handVelocityX * prediction, -0.97, 0.97),
      THREE.MathUtils.clamp(ch.handNdcY + ch.handVelocityY * prediction, -0.94, 0.94)
    );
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

    // Pet only when the fingertip ray actually intersects the cat's hit proxy.
    const cat = scene.getObjectByName('garden-cat');
    if (cat?.children[0]) {
      const hit = raycaster.intersectObject(cat.children[0], false)[0];
      if (hit) { wx = hit.point.x; wy = hit.point.y; wz = hit.point.z; }
    }
    ch.handWorldX = wx;
    ch.handWorldY = wy;
    ch.handWorldZ = wz;
    ch.cursorWorldX = wx;
    ch.cursorWorldY = wy;
    ch.cursorWorldZ = wz;
    ch.cursorActive = true;
    if (ch.handPinchPending) {
      ch.handPinchPending = false;
      // Invoke the click handler on the first interactive object actually hit
      // by the fingertip ray. Same-frame synthetic DOM taps lose R3F's pointer
      // state on some mobile browsers.
      if (!activateExactTarget(scratchNdc)) {
        pushIntentEvent(ch, 'grab_toy', wx, wy, wz);
      }
    }

    raycaster.ray.at(2.4, scratchHit);
    if (!initializedRef.current) {
      smoothPos.copy(scratchHit);
      initializedRef.current = true;
    } else {
      smoothPos.lerp(scratchHit, 1 - Math.exp(-35 * dt));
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
  }, -0.5);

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
