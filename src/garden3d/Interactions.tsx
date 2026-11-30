import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gardenAudio } from '../features/audio/GardenAudio';
import { useFrame, useThree } from '@react-three/fiber';
import type { WindSystem } from './WindSystem';
import { getTerrainHeight } from './terrainHeight';
import type { PointerTelemetry } from './types';
import { BALL_RADIUS, type ToyState } from './CatToys';
import {
  consumeIntentEvents,
  pushIntentEvent,
  wasEventConsumed,
  type SharedInputChannel,
} from './InputIntents';

interface WindInteractionProps {
  wind: WindSystem;
  paused: boolean;
  introActiveRef: React.MutableRefObject<boolean>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
  toyStateRef: React.MutableRefObject<ToyState>;
  onGust: (normX: number, strength: number) => void;
  onGroundAction: (x: number, y: number, z: number) => boolean; // true if Plant/Lantern consumed click
  onGroundRipple: (x: number, z: number) => void;
}

/**
 * Full 360-degree orbit + free-roam garden exploration camera controller:
 * - WASD / Arrow keys walk smoothly across the expanded 360° sanctuary
 * - Q / E trim height, Z / X / Wheel zoom, Right-drag or Shift+Drag pans
 * - Left-drag orbits full 360°, Double-click glides smoothly toward spot
 * - R or resetTrigger glides home to the default lily composition
 */
export function CameraController({
  paused,
  reducedMotion,
  holdTargetRef,
  introActiveRef,
  introPoseRef,
  pointerRef,
  inputChannelRef,
  toyStateRef,
  resetSignal,
  onRoamChange,
}: {
  paused: boolean;
  reducedMotion: boolean;
  holdTargetRef: React.MutableRefObject<THREE.Vector3 | null>;
  introActiveRef: React.MutableRefObject<boolean>;
  introPoseRef: React.MutableRefObject<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    handOffReady: boolean;
  }>;
  pointerRef: React.MutableRefObject<PointerTelemetry>;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
  toyStateRef: React.MutableRefObject<ToyState>;
  resetSignal: number;
  onRoamChange?: (roamed: boolean) => void;
}) {
  const { camera, gl, size } = useThree();
  const isNarrow = size.width < 700;
  const restRadius = isNarrow ? 3.85 : 3.2;

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = size.width / size.height < 0.85 ? 58 : size.height < 500 ? 46 : 38;
      camera.updateProjectionMatrix();
    }
  }, [camera, size.width, size.height]);

  const homeTarget = useMemo(() => new THREE.Vector3(0.45, 0.86, -0.35), []);
  const roamGoal = useRef(new THREE.Vector3(0.45, 0.86, -0.35));
  const currentTarget = useRef(new THREE.Vector3(0.45, 0.86, -0.35));
  const camOffset = useMemo(() => new THREE.Vector3(), []);
  const spherical = useRef(
    new THREE.Spherical(
      restRadius,
      Math.PI * 0.452,
      -0.22
    )
  );
  const velSph = useRef({ theta: 0, phi: 0, r: 0 });
  const heightOffsetRef = useRef(0.76);
  const keysHeldRef = useRef<Set<string>>(new Set());
  const drag = useRef<{ active: boolean; pan: boolean; x: number; y: number }>({
    active: false,
    pan: false,
    x: 0,
    y: 0,
  });
  const idleTimerRef = useRef(0);
  const elapsedRef = useRef(0);
  const isRoamedRef = useRef(false);
  const lastResetRef = useRef(resetSignal);
  const scratchDelta = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    if (resetSignal !== lastResetRef.current) {
      lastResetRef.current = resetSignal;
      roamGoal.current.copy(homeTarget);
      heightOffsetRef.current = 0.76;
      spherical.current.radius = restRadius;
      spherical.current.phi = Math.PI * 0.452;
      spherical.current.theta = -0.22;
      velSph.current.theta = 0;
      velSph.current.phi = 0;
      velSph.current.r = 0;
    }
  }, [resetSignal, homeTarget, restRadius]);

  useEffect(() => {
    if (!isRoamedRef.current) spherical.current.radius = restRadius;
  }, [restRadius]);

  useFrame((_, dt) => {
    if (paused) return;
    const safeDt = Math.min(dt, 0.05);
    idleTimerRef.current += safeDt;
    pointerRef.current.idleSeconds += safeDt;
    if (!paused) elapsedRef.current += safeDt;

    // During Cinematic Intro, hand exact pose directly without snapping
    if (introActiveRef.current) {
      camera.position.copy(introPoseRef.current.pos);
      camera.lookAt(introPoseRef.current.target);
      return;
    }

    if (introPoseRef.current.handOffReady) {
      introPoseRef.current.handOffReady = false;
      currentTarget.current.copy(introPoseRef.current.target);
      scratchDelta.subVectors(introPoseRef.current.pos, currentTarget.current);
      spherical.current.setFromVector3(scratchDelta);
      // Set home composition as smooth glide target so mid-intro Skip pulls out gracefully with zero snap
      roamGoal.current.copy(homeTarget);
      heightOffsetRef.current = 0.76;
      velSph.current.theta = 0;
      velSph.current.phi = 0;
      velSph.current.r = 0;
    }

    const holdTarget = holdTargetRef.current;

    if (holdTarget) {
      currentTarget.current.lerp(holdTarget, safeDt * 4.2);
      spherical.current.radius = THREE.MathUtils.lerp(spherical.current.radius, 1.38, safeDt * 4.2);
      spherical.current.phi = THREE.MathUtils.lerp(spherical.current.phi, Math.PI * 0.46, safeDt * 3.5);
    } else {
      // Smooth keyboard + mobile joystick walking relative to current camera yaw
      const keys = keysHeldRef.current;
      const joy = inputChannelRef.current;
      let moveFwd = joy.moveY;
      let moveRight = joy.moveX;
      let moveUp = 0;
      if (keys.has('w') || keys.has('arrowup')) moveFwd += 1;
      if (keys.has('s') || keys.has('arrowdown')) moveFwd -= 1;
      if (keys.has('d') || keys.has('arrowright')) moveRight += 1;
      if (keys.has('a') || keys.has('arrowleft')) moveRight -= 1;
      if (keys.has('e')) moveUp += 1;
      if (keys.has('q')) moveUp -= 1;

      if (Math.abs(moveFwd) > 0.04 || Math.abs(moveRight) > 0.04 || moveUp !== 0) {
        idleTimerRef.current = 0;
        const yaw = spherical.current.theta;
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        const rawLen = Math.hypot(moveFwd, moveRight);
        const clampLen = rawLen > 1 ? rawLen : 1;
        const nf = moveFwd / clampLen;
        const nr = moveRight / clampLen;
        const walkSpeed = 2.9 * safeDt;
        roamGoal.current.x += (-sinY * nf + cosY * nr) * walkSpeed;
        roamGoal.current.z += (-cosY * nf - sinY * nr) * walkSpeed;
        heightOffsetRef.current = THREE.MathUtils.clamp(
          heightOffsetRef.current + moveUp * 1.5 * safeDt,
          0.25,
          2.2
        );
      }

      // Clamp roaming cleanly inside the hedged cottage garden & orchard (zero bare perimeter visible)
      roamGoal.current.x = THREE.MathUtils.clamp(roamGoal.current.x, -4.1, 4.3);
      roamGoal.current.z = THREE.MathUtils.clamp(roamGoal.current.z, -6.3, 3.1);
      roamGoal.current.y =
        getTerrainHeight(roamGoal.current.x, roamGoal.current.z) + heightOffsetRef.current;

      currentTarget.current.lerp(roamGoal.current, THREE.MathUtils.clamp(safeDt * 6.5, 0, 1));

      // If skipped from close macro (< 2.0m), smoothly expand radius back to full garden view
      if (spherical.current.radius < restRadius - 0.15 && !drag.current.active && keys.size === 0) {
        spherical.current.radius = THREE.MathUtils.lerp(spherical.current.radius, restRadius, safeDt * 4.5);
        spherical.current.phi = THREE.MathUtils.lerp(spherical.current.phi, Math.PI * 0.452, safeDt * 4.5);
        spherical.current.theta = THREE.MathUtils.lerp(spherical.current.theta, -0.22, safeDt * 4.5);
      } else {
        spherical.current.theta += velSph.current.theta * safeDt;
        spherical.current.phi += velSph.current.phi * safeDt;
        spherical.current.radius += velSph.current.r * safeDt;
      }

      // Keep camera cleanly inside enclosed hedged perimeter at all 360° angles
      spherical.current.phi = THREE.MathUtils.clamp(spherical.current.phi, Math.PI * 0.18, Math.PI * 0.465);
      spherical.current.radius = THREE.MathUtils.clamp(spherical.current.radius, 1.05, 6.2);

      const damp = paused ? 0.96 : 0.88;
      velSph.current.theta *= damp;
      velSph.current.phi *= damp;
      velSph.current.r *= damp;

      if (!paused && !reducedMotion && !drag.current.active && idleTimerRef.current > 3.2) {
        const t = elapsedRef.current;
        spherical.current.theta += Math.sin(t * 0.25) * 0.00028;
      }

      // Emit roam threshold state only on boundary crossing (zero per-frame React updates)
      const roamed =
        Math.hypot(roamGoal.current.x - homeTarget.x, roamGoal.current.z - homeTarget.z) > 0.75 ||
        Math.abs(spherical.current.radius - restRadius) > 1.8;
      if (roamed !== isRoamedRef.current) {
        isRoamedRef.current = roamed;
        onRoamChange?.(roamed);
      }
    }

    spherical.current.makeSafe();
    camOffset.setFromSpherical(spherical.current);
    camera.position.copy(currentTarget.current).add(camOffset);
    const minCamY = getTerrainHeight(camera.position.x, camera.position.z) + 0.18;
    if (camera.position.y < minCamY) camera.position.y = minCamY;
    camera.lookAt(currentTarget.current);
  });

  useEffect(() => {
    const canvas = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerId === 99001) return;
      if (introActiveRef.current) return;
      if ((e.target as HTMLElement).closest('button, input, a')) return;
      idleTimerRef.current = 0;
      drag.current.active = true;
      drag.current.pan = e.button === 2 || e.shiftKey;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId === 99001) return;
      if (!drag.current.active || introActiveRef.current) return;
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

      if (drag.current.pan) {
        const yaw = spherical.current.theta;
        const panScale = spherical.current.radius * 0.0022;
        roamGoal.current.x += (-Math.cos(yaw) * dx - Math.sin(yaw) * dy) * panScale;
        roamGoal.current.z += (Math.sin(yaw) * dx - Math.cos(yaw) * dy) * panScale;
      } else {
        velSph.current.theta -= dx * 0.0034;
        velSph.current.phi -= dy * 0.0024;
      }
    };

    const onPointerUp = () => {
      drag.current.active = false;
      drag.current.pan = false;
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      if (introActiveRef.current) return;
      e.preventDefault();
      idleTimerRef.current = 0;
      velSph.current.r += e.deltaY * 0.0075;
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (introActiveRef.current) return;
      if ((e.target as HTMLElement).closest('button, input, a')) return;
      const ptr = pointerRef.current;
      if (ptr.inside) {
        roamGoal.current.x = THREE.MathUtils.clamp(ptr.worldX, -4.1, 4.3);
        roamGoal.current.z = THREE.MathUtils.clamp(ptr.worldZ, -6.3, 3.1);
        heightOffsetRef.current = 0.65;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (introActiveRef.current) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      keysHeldRef.current.add(k);
      if (k === 'z' || k === '-') velSph.current.r += 0.45;
      if (k === 'x' || k === '=') velSph.current.r -= 0.45;
      if (k === 'r') {
        roamGoal.current.copy(homeTarget);
        heightOffsetRef.current = 0.76;
        spherical.current.radius = restRadius;
        spherical.current.phi = Math.PI * 0.452;
        spherical.current.theta = -0.22;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      keysHeldRef.current.clear();
      drag.current.active = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [gl, introActiveRef, pointerRef, toyStateRef, homeTarget, restRadius]);

  return null;
}

/**
 * Throttled single-plane raycaster feeding the unified SharedInputChannel:
 * drains wind gust / ripple / call_cat intents cleanly inside useFrame without
 * adding fighting listeners or React state updates.
 */
export function WindInteraction({
  wind,
  paused,
  introActiveRef,
  pointerRef,
  inputChannelRef,
  toyStateRef,
  onGust,
  onGroundAction,
  onGroundRipple,
}: WindInteractionProps) {
  const { camera, gl } = useThree();

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const scratchNdc = useMemo(() => new THREE.Vector2(), []);
  const scratchHit = useMemo(() => new THREE.Vector3(), []);
  const lastWorldPt = useMemo(() => new THREE.Vector3(), []);

  const hasLastWorldRef = useRef(false);
  const downScreen = useRef({ active: false, x: 0, y: 0 });
  const prevTimeRef = useRef(0);
  const lastRaycastTsRef = useRef(0);
  const ballThrowVelRef = useRef({ x: 0, z: 0 });

  useFrame(() => {
    if (paused) return;
    consumeIntentEvents(inputChannelRef.current, (ev) => {
      if (ev.type === 'gust') {
        onGust(ev.normX, ev.strength);
      } else if (ev.type === 'ripple') {
        onGroundRipple(ev.x, ev.z);
      } else if (ev.type === 'call_cat') {
        gardenAudio.play('meow');
        const toy = toyStateRef.current;
        toy.treatActive = true;
        toy.treatAge = 0;
        toy.treatPos.set(ev.x, getTerrainHeight(ev.x, ev.z) + 0.015, ev.z);
      } else if (ev.type === 'grab_toy') {
        const toy = toyStateRef.current;
        if (toy.ballActive) {
          const dx = ev.x - toy.ballPos.x;
          const dz = ev.z - toy.ballPos.z;
          if (Math.hypot(dx, dz) < 0.85) {
            toy.ballVel.set(-dx * 2.1 + (Math.random() - 0.5) * 0.9, 1.35, -dz * 2.1 + (Math.random() - 0.5) * 0.9);
          }
        }
      }
    });
  });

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
      const dirY = raycaster.ray.direction.y;
      if (Math.abs(dirY) < 0.02) return false;
      // Analytical 3-step terrain height intersection (millimeter accurate with zero mesh raycast cost)
      let t = (0.12 - raycaster.ray.origin.y) / dirY;
      if (t <= 0) return false;
      for (let step = 0; step < 3; step++) {
        scratchHit.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, t);
        const h = getTerrainHeight(scratchHit.x, scratchHit.z);
        t = (h - raycaster.ray.origin.y) / dirY;
      }
      if (t <= 0) return false;
      scratchHit.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, t);
      return true;
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerId === 99001) return;
      if (introActiveRef.current) return;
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
      if (e.pointerId === 99001) return;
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

      ptr.worldX = THREE.MathUtils.clamp(scratchHit.x, -9.0, 9.0);
      ptr.worldY = scratchHit.y;
      ptr.worldZ = THREE.MathUtils.clamp(scratchHit.z, -10.0, 8.0);

      const ch = inputChannelRef.current;
      if (!ch.handActive) {
        ch.cursorWorldX = ptr.worldX;
        ch.cursorWorldY = ptr.worldY;
        ch.cursorWorldZ = ptr.worldZ;
        ch.cursorSpeed = ptr.speed;
        ch.cursorActive = true;
      }

      if (introActiveRef.current) return;

      if (toy.ballDragging && !paused) {
        const clampedX = THREE.MathUtils.clamp(scratchHit.x, -3.5, 3.8);
        const clampedZ = THREE.MathUtils.clamp(scratchHit.z, -3.5, 2.8);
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
          pushIntentEvent(ch, 'gust', scratchHit.x, scratchHit.y, scratchHit.z, normX, strength);
        }
      }
      lastWorldPt.copy(scratchHit);
      hasLastWorldRef.current = true;
      prevTimeRef.current = now;
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId === 99001) return;
      if (introActiveRef.current) {
        downScreen.current.active = false;
        return;
      }
      const toy = toyStateRef.current;
      if (toy.ballDragging) {
        toy.ballDragging = false;
        toy.ballVel.set(
          ballThrowVelRef.current.x,
          0.95 + Math.min(1.2, Math.hypot(ballThrowVelRef.current.x, ballThrowVelRef.current.z) * 0.25),
          ballThrowVelRef.current.z
        );
      } else if (downScreen.current.active && !paused && !wasEventConsumed(e)) {
        const moved = Math.hypot(e.clientX - downScreen.current.x, e.clientY - downScreen.current.y);
        if (moved < 7 && raycastGround(e.clientX, e.clientY)) {
          const consumed = onGroundAction(scratchHit.x, getTerrainHeight(scratchHit.x, scratchHit.z), scratchHit.z);
          if (!consumed) {
            onGroundRipple(scratchHit.x, scratchHit.z);
            if (
              toy.toyMode === 'none' &&
              scratchHit.x > -2.5 &&
              scratchHit.x < 3.5 &&
              scratchHit.z > -3.5 &&
              scratchHit.z < 2.6
            ) {
              pushIntentEvent(
                inputChannelRef.current,
                'call_cat',
                scratchHit.x,
                getTerrainHeight(scratchHit.x, scratchHit.z),
                scratchHit.z
              );
            }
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
    introActiveRef,
    wind,
    onGroundAction,
    onGroundRipple,
    pointerRef,
    inputChannelRef,
    toyStateRef,
    raycaster,
    scratchNdc,
    scratchHit,
    lastWorldPt,
  ]);

  return null;
}
