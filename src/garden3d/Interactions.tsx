import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { WindSystem } from './WindSystem';
import { getTerrainHeight } from './terrainHeight';
import type { PointerTelemetry } from './types';
import { BALL_RADIUS, type ToyState } from './CatToys';

interface WindInteractionProps {
  wind: WindSystem;
  paused: boolean;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  toyStateRef: React.MutableRefObject<ToyState>;
  onGust: (normX: number, strength: number) => void;
  onGroundRipple: (x: number, z: number) => void;
}

/**
 * Camera controller: gentle cinematic intro (skipped on reduced motion),
 * smooth inertia drag + zoom + WASD/Arrow keys, slow idle drift, and
 * zero-re-render hold-to-admire close focus pull on a lily.
 */
export function CameraController({
  paused,
  reducedMotion,
  holdTargetRef,
  pointerRef,
  toyStateRef,
}: {
  paused: boolean;
  reducedMotion: boolean;
  holdTargetRef: React.MutableRefObject<THREE.Vector3 | null>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  toyStateRef: React.MutableRefObject<ToyState>;
}) {
  const { camera, gl, size } = useThree();
  const isNarrow = size.width < 700;
  const restRadius = isNarrow ? 3.85 : 3.2;

  const restTarget = useMemo(() => new THREE.Vector3(0.45, 0.86, -0.35), []);
  const currentTarget = useRef(new THREE.Vector3(0.45, 0.86, -0.35));
  const camOffset = useMemo(() => new THREE.Vector3(), []);
  const spherical = useRef(
    new THREE.Spherical(
      reducedMotion ? restRadius : restRadius + 0.85,
      reducedMotion ? Math.PI * 0.455 : Math.PI * 0.415,
      reducedMotion ? -0.22 : -0.44
    )
  );
  const velSph = useRef({ theta: 0, phi: 0, r: 0 });
  const drag = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const introRef = useRef(!reducedMotion);
  const introTimerRef = useRef(0);
  const idleTimerRef = useRef(0);
  const elapsedRef = useRef(0);

  useFrame((_, dt) => {
    const safeDt = Math.min(dt, 0.05);
    introTimerRef.current += safeDt;
    idleTimerRef.current += safeDt;
    pointerRef.current.idleSeconds += safeDt;
    if (!paused) elapsedRef.current += safeDt;

    const holdTarget = holdTargetRef.current;

    if (holdTarget) {
      currentTarget.current.lerp(holdTarget, safeDt * 4.2);
      spherical.current.radius = THREE.MathUtils.lerp(spherical.current.radius, 1.38, safeDt * 4.2);
      spherical.current.phi = THREE.MathUtils.lerp(spherical.current.phi, Math.PI * 0.46, safeDt * 3.5);
    } else {
      currentTarget.current.lerp(restTarget, safeDt * 3.2);

      if (introRef.current) {
        const p = Math.min(1, introTimerRef.current / 2.6);
        const eased = p * p * (3 - 2 * p);
        spherical.current.theta = THREE.MathUtils.lerp(-0.44, -0.22, eased);
        spherical.current.phi = THREE.MathUtils.lerp(Math.PI * 0.415, Math.PI * 0.455, eased);
        spherical.current.radius = THREE.MathUtils.lerp(restRadius + 0.85, restRadius, eased);
        if (p >= 1) introRef.current = false;
      } else {
        spherical.current.theta += velSph.current.theta * safeDt;
        spherical.current.phi += velSph.current.phi * safeDt;
        spherical.current.radius += velSph.current.r * safeDt;

        spherical.current.theta = THREE.MathUtils.clamp(spherical.current.theta, -0.85, 0.65);
        spherical.current.phi = THREE.MathUtils.clamp(spherical.current.phi, Math.PI * 0.3, Math.PI * 0.475);
        spherical.current.radius = THREE.MathUtils.clamp(spherical.current.radius, 1.8, 5.8);

        const damp = paused ? 0.98 : 0.9;
        velSph.current.theta *= damp;
        velSph.current.phi *= damp;
        velSph.current.r *= damp;

        if (!paused && !reducedMotion && !drag.current.active && idleTimerRef.current > 2.8) {
          const t = elapsedRef.current;
          spherical.current.theta += Math.sin(t * 0.28) * 0.00035;
          spherical.current.phi += Math.cos(t * 0.21) * 0.00018;
        }
      }
    }

    spherical.current.makeSafe();
    camOffset.setFromSpherical(spherical.current);
    camera.position.copy(currentTarget.current).add(camOffset);
    camera.lookAt(currentTarget.current);
  });

  useEffect(() => {
    const canvas = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, input, a')) return;
      introRef.current = false;
      idleTimerRef.current = 0;
      drag.current.active = true;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag.current.active) return;
      if (toyStateRef.current.ballDragging) {
        drag.current.x = e.clientX;
        drag.current.y = e.clientY;
        return;
      }
      idleTimerRef.current = 0;
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
      velSph.current.theta -= dx * 0.0032;
      velSph.current.phi -= dy * 0.0022;
    };

    const onPointerUp = () => {
      drag.current.active = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      introRef.current = false;
      idleTimerRef.current = 0;
      velSph.current.r += e.deltaY * 0.006;
    };

    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's', 'z', 'x'].includes(k)) {
        introRef.current = false;
        idleTimerRef.current = 0;
      }
      if (k === 'arrowleft' || k === 'a') velSph.current.theta -= 0.08;
      if (k === 'arrowright' || k === 'd') velSph.current.theta += 0.08;
      if (k === 'arrowup' || k === 'w') velSph.current.phi -= 0.06;
      if (k === 'arrowdown' || k === 's') velSph.current.phi += 0.06;
      if (k === 'z' || k === '-') velSph.current.r += 0.35;
      if (k === 'x' || k === '=') velSph.current.r -= 0.35;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [gl, toyStateRef]);

  return null;
}

/**
 * Throttled single-plane raycaster updating shared pointer world telemetry
 * in-place (zero allocations), dragging/flicking the yarn ball, and sending
 * directional wind gusts + ground ripple / cat call markers.
 */
export function WindInteraction({
  wind,
  paused,
  pointerRef,
  toyStateRef,
  onGust,
  onGroundRipple,
}: WindInteractionProps) {
  const { camera, gl } = useThree();

  // Persistent scratch math objects — zero allocations
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const groundPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.05), []);
  const scratchNdc = useMemo(() => new THREE.Vector2(), []);
  const scratchHit = useMemo(() => new THREE.Vector3(), []);
  const lastWorldPt = useMemo(() => new THREE.Vector3(), []);

  const hasLastWorldRef = useRef(false);
  const downScreen = useRef({ active: false, x: 0, y: 0 });
  const prevTimeRef = useRef(0);
  const lastRaycastTsRef = useRef(0);
  const ballThrowVelRef = useRef({ x: 0, z: 0 });

  useEffect(() => {
    const canvas = gl.domElement;

    const raycastGround = (cx: number, cy: number): boolean => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      scratchNdc.set(
        ((cx - rect.left) / rect.width) * 2 - 1,
        -((cy - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(scratchNdc, camera);
      const hit = raycaster.ray.intersectPlane(groundPlane, scratchHit);
      return hit !== null;
    };

    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, input, a')) return;
      const now = performance.now();
      downScreen.current.active = true;
      downScreen.current.x = e.clientX;
      downScreen.current.y = e.clientY;
      prevTimeRef.current = now;
      lastRaycastTsRef.current = now;

      if (raycastGround(e.clientX, e.clientY)) {
        lastWorldPt.copy(scratchHit);
        hasLastWorldRef.current = true;
        pointerRef.current.worldX = scratchHit.x;
        pointerRef.current.worldY = scratchHit.y;
        pointerRef.current.worldZ = scratchHit.z;

        const toy = toyStateRef.current;
        if (toy.ballActive) {
          const dist = Math.hypot(scratchHit.x - toy.ballPos.x, scratchHit.z - toy.ballPos.z);
          if (dist < 0.34) {
            toy.ballDragging = true;
            ballThrowVelRef.current.x = 0;
            ballThrowVelRef.current.z = 0;
          }
        }
      } else {
        hasLastWorldRef.current = false;
      }
    };

    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const ptr = pointerRef.current;
      const dt = Math.max(0.012, (now - ptr.lastMoveTs) / 1000);
      const spd = Math.hypot(px - ptr.x, py - ptr.y) / dt;

      ptr.x = px;
      ptr.y = py;
      ptr.ndcX = rect.width > 0 ? (px / rect.width) * 2 - 1 : 0;
      ptr.ndcY = rect.height > 0 ? -(py / rect.height) * 2 + 1 : 0;
      ptr.speed = spd;
      ptr.inside = true;
      ptr.idleSeconds = 0;
      ptr.lastMoveTs = now;

      const toy = toyStateRef.current;
      const needRaycast =
        toy.ballDragging ||
        toy.featherActive ||
        downScreen.current.active ||
        now - lastRaycastTsRef.current >= 28;

      if (!needRaycast) return;
      lastRaycastTsRef.current = now;

      if (!raycastGround(e.clientX, e.clientY)) return;

      ptr.worldX = THREE.MathUtils.clamp(scratchHit.x, -4.5, 4.5);
      ptr.worldY = scratchHit.y;
      ptr.worldZ = THREE.MathUtils.clamp(scratchHit.z, -5.0, 3.5);

      if (toy.ballDragging && !paused) {
        const clampedX = THREE.MathUtils.clamp(scratchHit.x, -2.2, 2.55);
        const clampedZ = THREE.MathUtils.clamp(scratchHit.z, -2.85, 1.95);
        const moveDt = Math.max(0.012, (now - prevTimeRef.current) / 1000);
        const vx = THREE.MathUtils.clamp((clampedX - toy.ballPos.x) / moveDt, -5.5, 5.5);
        const vz = THREE.MathUtils.clamp((clampedZ - toy.ballPos.z) / moveDt, -5.5, 5.5);
        ballThrowVelRef.current.x = ballThrowVelRef.current.x * 0.55 + vx * 0.45;
        ballThrowVelRef.current.z = ballThrowVelRef.current.z * 0.55 + vz * 0.45;
        toy.ballPos.set(clampedX, getTerrainHeight(clampedX, clampedZ) + BALL_RADIUS + 0.08, clampedZ);
        prevTimeRef.current = now;
        return;
      }

      if (!downScreen.current.active || paused) return;

      const gustDt = Math.max(0.016, (now - prevTimeRef.current) / 1000);
      if (hasLastWorldRef.current) {
        const dx = scratchHit.x - lastWorldPt.x;
        if (Math.abs(dx) > 0.03) {
          const strength = THREE.MathUtils.clamp((dx / gustDt) * 0.14, -2.5, 2.5);
          const normX = (scratchHit.x / 40) * 0.5 + 0.5;
          onGust(normX, strength);
        }
      }
      lastWorldPt.copy(scratchHit);
      hasLastWorldRef.current = true;
      prevTimeRef.current = now;
    };

    const onUp = (e: PointerEvent) => {
      const toy = toyStateRef.current;
      if (toy.ballDragging) {
        toy.ballDragging = false;
        toy.ballVel.set(
          ballThrowVelRef.current.x,
          0.95 + Math.min(1.2, Math.hypot(ballThrowVelRef.current.x, ballThrowVelRef.current.z) * 0.25),
          ballThrowVelRef.current.z
        );
      } else if (downScreen.current.active && !paused) {
        const moved = Math.hypot(e.clientX - downScreen.current.x, e.clientY - downScreen.current.y);
        if (moved < 7 && raycastGround(e.clientX, e.clientY)) {
          onGroundRipple(scratchHit.x, scratchHit.z);
          if (
            toy.toyMode === 'none' &&
            scratchHit.x > -2.0 &&
            scratchHit.x < 2.6 &&
            scratchHit.z > -3.0 &&
            scratchHit.z < 2.0
          ) {
            toy.treatActive = true;
            toy.treatAge = 0;
            toy.treatPos.set(
              scratchHit.x,
              getTerrainHeight(scratchHit.x, scratchHit.z) + 0.015,
              scratchHit.z
            );
          }
        }
      }
      downScreen.current.active = false;
      hasLastWorldRef.current = false;
    };

    const onLeave = () => {
      pointerRef.current.inside = false;
    };
    const onEnter = () => {
      pointerRef.current.inside = true;
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerenter', onEnter);

    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerenter', onEnter);
    };
  }, [
    gl,
    camera,
    paused,
    wind,
    onGust,
    onGroundRipple,
    pointerRef,
    toyStateRef,
    raycaster,
    groundPlane,
    scratchNdc,
    scratchHit,
    lastWorldPt,
  ]);

  return null;
}
