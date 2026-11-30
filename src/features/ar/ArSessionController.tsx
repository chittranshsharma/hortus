import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { takeGardenArSession } from './sessionRequest';

interface ArSessionControllerProps {
  worldRootRef: React.MutableRefObject<THREE.Group | null>;
  overlayRoot: HTMLElement | null;
  onSessionStateChange: (active: boolean) => void;
  onPlacedChange: (placed: boolean) => void;
  onSurfaceChange: (found: boolean) => void;
  onExit: (message?: string) => void;
  recenterSignal: number;
}

interface XrFrameLike {
  getHitTestResults?: (src: unknown) => Array<{
    getPose: (refSpace: unknown) => { transform: { matrix: Float32Array } } | null;
  }>;
  getLightEstimate?: (probe: unknown) => {
    primaryLightDirection?: { x: number; y: number; z: number };
    primaryLightIntensity?: { x: number; y: number; z: number };
  } | null;
}

interface XrSessionLike {
  addEventListener: (type: string, cb: () => void) => void;
  removeEventListener: (type: string, cb: () => void) => void;
  requestReferenceSpace: (type: string) => Promise<unknown>;
  requestHitTestSource?: (opts: { space: unknown }) => Promise<{ cancel: () => void }>;
  requestLightProbe?: () => Promise<unknown>;
  end: () => Promise<void>;
}

export const ArSessionController: React.FC<ArSessionControllerProps> = ({
  worldRootRef,
  overlayRoot,
  onSessionStateChange,
  onPlacedChange,
  onSurfaceChange,
  onExit,
  recenterSignal,
}) => {
  const { gl, scene, camera } = useThree();

  const [placed, setPlaced] = useState(false);
  const placedRef = useRef(false);
  const lastHitRef = useRef(-Infinity);
  const surfaceFoundRef = useRef(false);
  const anchorMatrixRef = useRef(new THREE.Matrix4());
  const reticleMatrixRef = useRef(new THREE.Matrix4());
  const reticleValidRef = useRef(false);
  const scaleRef = useRef(1.0);
  const yawRef = useRef(0);
  const lightDirRef = useRef(new THREE.Vector3(0.55, 1.0, 0.5).normalize());
  const lightIntensityRef = useRef(1.85);
  const anchorPosition = useMemo(() => new THREE.Vector3(), []);
  const anchorQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const anchorScale = useMemo(() => new THREE.Vector3(), []);
  const yawQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  const reticleRef = useRef<THREE.Mesh>(null!);
  const arLightRef = useRef<THREE.DirectionalLight>(null!);
  const hitTestSourceRef = useRef<{ cancel: () => void } | null>(null);
  const refSpaceRef = useRef<unknown>(null);
  const lightProbeRef = useRef<unknown>(null);
  const sessionRef = useRef<XrSessionLike | null>(null);

  const reticleGeo = useMemo(() => {
    const g = new THREE.RingGeometry(0.11, 0.14, 36);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const reticleMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#f6e7c1',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      }),
    []
  );

  useEffect(() => {
    return () => {
      reticleGeo.dispose();
      reticleMat.dispose();
    };
  }, [reticleGeo, reticleMat]);

  const placeOnSurface = useCallback(() => {
    if (!reticleValidRef.current) return;
    anchorMatrixRef.current.copy(reticleMatrixRef.current);
    placedRef.current = true;
    setPlaced(true);
    onPlacedChange(true);
  }, [onPlacedChange]);

  useEffect(() => {
    if (recenterSignal > 0) placeOnSurface();
  }, [recenterSignal, placeOnSurface]);

  useEffect(() => {
    if (!overlayRoot) return;
    let down: { x: number; y: number; time: number } | null = null;
    const onDown = (event: PointerEvent): void => {
      if ((event.target as HTMLElement).closest('button') || !event.isPrimary) { down = null; return; }
      down = { x: event.clientX, y: event.clientY, time: performance.now() };
    };
    const onUp = (event: PointerEvent): void => {
      if (down && performance.now() - down.time < 600 && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 14) placeOnSurface();
      down = null;
    };
    const cancel = (): void => { down = null; };
    overlayRoot.addEventListener('pointerdown', onDown);
    overlayRoot.addEventListener('pointerup', onUp);
    overlayRoot.addEventListener('pointercancel', cancel);
    return () => {
      overlayRoot.removeEventListener('pointerdown', onDown);
      overlayRoot.removeEventListener('pointerup', onUp);
      overlayRoot.removeEventListener('pointercancel', cancel);
    };
  }, [overlayRoot, placeOnSurface]);

  // Two-finger pinch scale & twist rotation inside XR DOM overlay
  useEffect(() => {
    if (!overlayRoot) return;
    const preventHudPlacement = (event: Event): void => {
      if ((event.target as HTMLElement).closest('button')) event.preventDefault();
    };
    overlayRoot.addEventListener('beforexrselect', preventHudPlacement);
    let prevDist = 0;
    let prevAngle = 0;

    const onTouchMove = (e: TouchEvent) => {
      if (!placedRef.current || e.touches.length !== 2) return;
      e.preventDefault();
      const dx = e.touches[1].clientX - e.touches[0].clientX;
      const dy = e.touches[1].clientY - e.touches[0].clientY;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      if (prevDist > 0) {
        scaleRef.current = THREE.MathUtils.clamp(scaleRef.current * (dist / prevDist), 0.45, 1.85);
        yawRef.current += angle - prevAngle;
      }
      prevDist = dist;
      prevAngle = angle;
    };
    const resetPinch = () => {
      prevDist = 0;
    };

    overlayRoot.addEventListener('touchmove', onTouchMove, { passive: false });
    overlayRoot.addEventListener('touchend', resetPinch);
    overlayRoot.addEventListener('touchcancel', resetPinch);
    return () => {
      overlayRoot.removeEventListener('beforexrselect', preventHudPlacement);
      overlayRoot.removeEventListener('touchmove', onTouchMove);
      overlayRoot.removeEventListener('touchend', resetPinch);
      overlayRoot.removeEventListener('touchcancel', resetPinch);
    };
  }, [overlayRoot]);

  useEffect(() => {
    let cancelled = false;
    const savedBg = scene.background;
    const savedFog = scene.fog;
    const savedClearAlpha = gl.getClearAlpha();
    const savedCamPos = camera.position.clone();
    const savedCamQuat = camera.quaternion.clone();
    const savedXrEnabled = gl.xr.enabled;

    const onSelect = placeOnSurface;
    let activeSelectHandler: (() => void) | null = null;
    let activeEndHandler: (() => void) | null = null;

    let cleaned = false;
    const cleanupSession = async (msg?: string) => {
      if (cleaned) return;
      cleaned = true;
      try {
        hitTestSourceRef.current?.cancel();
      } catch {
        // Ignore hit-test cancel error
      }
      hitTestSourceRef.current = null;
      refSpaceRef.current = null;
      lightProbeRef.current = null;

      if (sessionRef.current) {
        const s = sessionRef.current;
        sessionRef.current = null;
        if (activeSelectHandler) {
          s.removeEventListener('select', activeSelectHandler);
          activeSelectHandler = null;
        }
        if (activeEndHandler) {
          s.removeEventListener('end', activeEndHandler);
          activeEndHandler = null;
        }
        try {
          await gl.xr.setSession(null);
        } catch {
          // Ignore unset error
        }
        try {
          await s.end();
        } catch {
          // Session might already be ended by browser
        }
      }

      scaleRef.current = 1.0;
      yawRef.current = 0;
      if (worldRootRef.current) {
        worldRootRef.current.visible = true;
        worldRootRef.current.position.set(0, 0, 0);
        worldRootRef.current.quaternion.identity();
        worldRootRef.current.scale.setScalar(1);
      }
      gl.xr.enabled = savedXrEnabled;
      scene.background = savedBg;
      scene.fog = savedFog;
      gl.setClearAlpha(savedClearAlpha);
      camera.position.copy(savedCamPos);
      camera.quaternion.copy(savedCamQuat);
      onSessionStateChange(false);
      onPlacedChange(false);
      onSurfaceChange(false);
      onExit(msg);
    };

    const startAr = async () => {
      try {
        const session = await takeGardenArSession() as unknown as XrSessionLike;
        if (cancelled) {
          await session.end().catch(() => {});
          return;
        }
        sessionRef.current = session;

        gl.xr.enabled = true;
        scene.background = null;
        scene.fog = null;
        gl.setClearAlpha(0);

        gl.xr.setReferenceSpaceType('local');
        await gl.xr.setSession(session as unknown as XRSession);

        refSpaceRef.current = await session.requestReferenceSpace('local');
        const viewerSpace = await session.requestReferenceSpace('viewer');
        if (!session.requestHitTestSource) throw new Error('Surface detection is unavailable.');
        hitTestSourceRef.current = await session.requestHitTestSource({ space: viewerSpace });
        if (session.requestLightProbe) {
          try {
            lightProbeRef.current = await session.requestLightProbe();
          } catch {
            lightProbeRef.current = null;
          }
        }

        const onEnd = () => {
          void cleanupSession();
        };

        activeSelectHandler = onSelect;
        activeEndHandler = onEnd;
        session.addEventListener('select', onSelect);
        session.addEventListener('end', onEnd);
        onSessionStateChange(true);
      } catch {
        if (!cancelled) {
          await cleanupSession('Could not start AR camera session on this device.');
        }
      }
    };

    void startAr();

    return () => {
      cancelled = true;
      void cleanupSession();
    };
  }, [gl, scene, camera, overlayRoot, onSessionStateChange, onPlacedChange, onSurfaceChange, onExit, placeOnSurface, worldRootRef]);

  useFrame((_state, _dt, xrFrame) => {
    const frame = xrFrame as unknown as XrFrameLike | undefined;
    const refSpace = gl.xr.getReferenceSpace() ?? refSpaceRef.current;

    reticleValidRef.current = performance.now() - lastHitRef.current < 500;
    if (frame && refSpace && hitTestSourceRef.current && frame.getHitTestResults) {
      const results = frame.getHitTestResults(hitTestSourceRef.current);
      if (results.length > 0) {
        const pose = results[0].getPose(refSpace);
        if (pose) {
          reticleMatrixRef.current.fromArray(pose.transform.matrix);
          reticleValidRef.current = true;
          lastHitRef.current = performance.now();
        }
      }
    }

    if (frame && lightProbeRef.current && frame.getLightEstimate) {
      const est = frame.getLightEstimate(lightProbeRef.current);
      if (est?.primaryLightDirection) {
        lightDirRef.current
          .set(est.primaryLightDirection.x, Math.max(0.25, est.primaryLightDirection.y), est.primaryLightDirection.z)
          .normalize();
      }
      if (est?.primaryLightIntensity) {
        const lum =
          est.primaryLightIntensity.x * 0.2126 +
          est.primaryLightIntensity.y * 0.7152 +
          est.primaryLightIntensity.z * 0.0722;
        lightIntensityRef.current = THREE.MathUtils.clamp(lum * 1.35 + 0.9, 0.9, 3.0);
      }
    }
    if (arLightRef.current) {
      arLightRef.current.position.copy(lightDirRef.current).multiplyScalar(1.4);
      arLightRef.current.intensity = THREE.MathUtils.clamp(lightIntensityRef.current, 0.8, 2.4);
    }

    if (surfaceFoundRef.current !== reticleValidRef.current) {
      surfaceFoundRef.current = reticleValidRef.current;
      onSurfaceChange(reticleValidRef.current);
    }
    if (reticleRef.current) {
      reticleRef.current.visible = reticleValidRef.current;
      if (reticleValidRef.current) {
        reticleMatrixRef.current.decompose(
          reticleRef.current.position,
          reticleRef.current.quaternion,
          reticleRef.current.scale
        );
      }
    }

    // AR uses the actual garden that is already loaded on the page. Freeze its
    // simulation, miniaturize it at the hit-test anchor, and retain all real
    // materials, flowers, cottage details, cat, paths and planting—not a fake
    // low-poly tray.
    const world = worldRootRef.current;
    if (world) {
      world.visible = placedRef.current;
      if (placedRef.current) {
        anchorMatrixRef.current.decompose(anchorPosition, anchorQuaternion, anchorScale);
        yawQuaternion.setFromAxisAngle(upAxis, yawRef.current);
        anchorQuaternion.multiply(yawQuaternion);
        world.position.copy(anchorPosition);
        world.quaternion.copy(anchorQuaternion);
        world.scale.setScalar(0.085 * scaleRef.current);
      }
    }
  });

  return (
    <>
      <mesh ref={reticleRef} geometry={reticleGeo} material={reticleMat} visible={false} />
      {placed && <ambientLight intensity={0.38} color="#fff1d7" />}
      {placed && (
        <directionalLight
          ref={arLightRef}
          position={[0.7, 1.4, 0.8]}
          color="#ffe6be"
          intensity={1.6}
        />
      )}
    </>
  );
};

export default ArSessionController;
