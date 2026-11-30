import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ArDiorama } from '../../garden3d/ArDiorama';
import type { SavedPlantedLily } from '../../utils/storage';
import type { WindSystem } from '../../garden3d/WindSystem';

interface ArSessionControllerProps {
  wind: WindSystem;
  plantedLilies: SavedPlantedLily[];
  overlayRoot: HTMLElement | null;
  onSessionStateChange: (active: boolean) => void;
  onPlacedChange: (placed: boolean) => void;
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
  wind,
  plantedLilies,
  overlayRoot,
  onSessionStateChange,
  onPlacedChange,
  onExit,
  recenterSignal,
}) => {
  const { gl, scene, camera } = useThree();

  const [placed, setPlaced] = useState(false);
  const placedRef = useRef(false);
  const anchorMatrixRef = useRef(new THREE.Matrix4());
  const reticleMatrixRef = useRef(new THREE.Matrix4());
  const reticleValidRef = useRef(false);
  const scaleRef = useRef(1.0);
  const yawRef = useRef(0);
  const lightDirRef = useRef(new THREE.Vector3(0.55, 1.0, 0.5).normalize());
  const lightIntensityRef = useRef(1.85);

  const reticleRef = useRef<THREE.Mesh>(null!);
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

  useEffect(() => {
    if (recenterSignal > 0 && reticleValidRef.current) {
      anchorMatrixRef.current.copy(reticleMatrixRef.current);
      setPlaced(true);
      placedRef.current = true;
      onPlacedChange(true);
    }
  }, [recenterSignal, onPlacedChange]);

  // Two-finger pinch scale & twist rotation inside XR DOM overlay
  useEffect(() => {
    if (!overlayRoot) return;
    let prevDist = 0;
    let prevAngle = 0;

    const onTouchMove = (e: TouchEvent) => {
      if (!placedRef.current || e.touches.length !== 2) return;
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

    overlayRoot.addEventListener('touchmove', onTouchMove, { passive: true });
    overlayRoot.addEventListener('touchend', resetPinch);
    overlayRoot.addEventListener('touchcancel', resetPinch);
    return () => {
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

    const cleanupSession = async (msg?: string) => {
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

      gl.xr.enabled = savedXrEnabled;
      scene.background = savedBg;
      scene.fog = savedFog;
      gl.setClearAlpha(savedClearAlpha);
      camera.position.copy(savedCamPos);
      camera.quaternion.copy(savedCamQuat);
      onSessionStateChange(false);
      onPlacedChange(false);
      onExit(msg);
    };

    const startAr = async () => {
      const nav = navigator as Navigator & {
        xr?: {
          requestSession: (mode: string, init: Record<string, unknown>) => Promise<XrSessionLike>;
        };
      };
      if (!nav.xr) {
        onExit('WebXR is not available on this device.');
        return;
      }

      try {
        const sessionInit: Record<string, unknown> = {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['light-estimation', 'local-floor', ...(overlayRoot ? ['dom-overlay'] : [])],
        };
        if (overlayRoot) {
          sessionInit.domOverlay = { root: overlayRoot };
        }

        const session = await nav.xr.requestSession('immersive-ar', sessionInit);
        if (cancelled) {
          await session.end().catch(() => {});
          return;
        }
        sessionRef.current = session;

        gl.xr.enabled = true;
        scene.background = null;
        scene.fog = null;
        gl.setClearAlpha(0);

        await gl.xr.setSession(session as unknown as XRSession);

        refSpaceRef.current = await session.requestReferenceSpace('local');
        const viewerSpace = await session.requestReferenceSpace('viewer');
        if (session.requestHitTestSource) {
          hitTestSourceRef.current = await session.requestHitTestSource({ space: viewerSpace });
        }
        if (session.requestLightProbe) {
          try {
            lightProbeRef.current = await session.requestLightProbe();
          } catch {
            lightProbeRef.current = null;
          }
        }

        const onSelect = () => {
          if (!reticleValidRef.current) return;
          anchorMatrixRef.current.copy(reticleMatrixRef.current);
          placedRef.current = true;
          setPlaced(true);
          onPlacedChange(true);
        };
        const onEnd = () => {
          void cleanupSession();
        };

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
  }, [gl, scene, camera, overlayRoot, onSessionStateChange, onPlacedChange, onExit]);

  useFrame((state) => {
    const frame = state.gl.xr.getFrame?.() as unknown as XrFrameLike | undefined;
    const refSpace = refSpaceRef.current;

    if (frame && refSpace && hitTestSourceRef.current && frame.getHitTestResults) {
      const results = frame.getHitTestResults(hitTestSourceRef.current);
      if (results.length > 0) {
        const pose = results[0].getPose(refSpace);
        if (pose) {
          reticleMatrixRef.current.fromArray(pose.transform.matrix);
          reticleValidRef.current = true;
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
  });

  return (
    <>
      <mesh ref={reticleRef} geometry={reticleGeo} material={reticleMat} visible={false} />
      <ArDiorama
        wind={wind}
        plantedLilies={plantedLilies}
        placed={placed}
        anchorMatrix={anchorMatrixRef.current}
        scale={scaleRef.current}
        yaw={yawRef.current}
        lightDirRef={lightDirRef}
        lightIntensityRef={lightIntensityRef}
      />
    </>
  );
};

export default ArSessionController;
