import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { LILY_PLACEMENTS, getLilyHeadWorldPos } from './Lilies';
import type { WindSystem } from './WindSystem';

export interface IntroPoseState {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  handOffReady: boolean;
  dofBokeh: number;
  dofTarget: THREE.Vector3;
}

export function createInitialIntroPose(): IntroPoseState {
  return {
    pos: new THREE.Vector3(0.45, 1.2, 2.8),
    target: new THREE.Vector3(0.45, 0.86, -0.35),
    handOffReady: false,
    dofBokeh: 0,
    dofTarget: new THREE.Vector3(0.66, 1.15, 0.14),
  };
}

interface CinematicIntroProps {
  wind: WindSystem;
  active: boolean;
  paused: boolean;
  introActiveRef: React.MutableRefObject<boolean>;
  introPoseRef: React.MutableRefObject<IntroPoseState>;
  onRevealUi: () => void;
  onFinish: () => void;
}

function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * 8.5-second macro-to-garden cinematic opening sweep with rack focus
 * and gentle opening breeze, handing off seamlessly to free-roam orbit.
 */
export function CinematicIntro({
  wind,
  active,
  paused,
  introActiveRef,
  introPoseRef,
  onRevealUi,
  onFinish,
}: CinematicIntroProps) {
  const { size } = useThree();
  const isNarrow = size.width < 700;
  const duration = 8.5;

  const elapsedRef = useRef(0);
  const revealedRef = useRef(false);
  const gustInjectedRef = useRef(false);
  const wasActiveRef = useRef(false);

  const heroHead = useMemo(() => {
    const out = new THREE.Vector3();
    getLilyHeadWorldPos(LILY_PLACEMENTS[0], out);
    return out;
  }, []);

  const macroTarget = useMemo(
    () => new THREE.Vector3(heroHead.x - 0.01, heroHead.y + 0.09, heroHead.z + 0.02),
    [heroHead]
  );
  const macroPosStart = useMemo(
    () => new THREE.Vector3(heroHead.x - 0.14, heroHead.y + 0.2, heroHead.z + 0.42),
    [heroHead]
  );
  const macroPosMid = useMemo(
    () => new THREE.Vector3(heroHead.x + 0.24, heroHead.y + 0.34, heroHead.z + 0.88),
    [heroHead]
  );
  const finalTarget = useMemo(() => new THREE.Vector3(0.45, 0.86, -0.35), []);
  const finalPos = useMemo(() => {
    const radius = isNarrow ? 3.85 : 3.2;
    const sph = new THREE.Spherical(radius, Math.PI * 0.452, -0.22);
    return new THREE.Vector3().setFromSpherical(sph).add(finalTarget);
  }, [isNarrow, finalTarget]);

  const tmpMidPos = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    if (active && !wasActiveRef.current) {
      wasActiveRef.current = true;
      elapsedRef.current = 0;
      revealedRef.current = false;
      gustInjectedRef.current = false;
      introActiveRef.current = true;
      introPoseRef.current.pos.copy(macroPosStart);
      introPoseRef.current.target.copy(macroTarget);
      introPoseRef.current.dofTarget.copy(macroTarget);
      introPoseRef.current.dofBokeh = 3.6;
      introPoseRef.current.handOffReady = false;
    } else if (!active && wasActiveRef.current) {
      wasActiveRef.current = false;
      if (introActiveRef.current) {
        introActiveRef.current = false;
        introPoseRef.current.handOffReady = true;
      }
      introPoseRef.current.dofBokeh = 0;
    }
  }, [active, introActiveRef, introPoseRef, macroPosStart, macroTarget]);

  useFrame((_, dt) => {
    if (!active) return;

    const safeDt = Math.min(dt, 0.05);
    if (!paused) {
      elapsedRef.current += safeDt;
    }

    const rawT = Math.min(1, elapsedRef.current / duration);

    if (!gustInjectedRef.current && elapsedRef.current > 0.35) {
      gustInjectedRef.current = true;
      wind.injectGust(0.55, 0.65, 0.2);
    }

    if (!revealedRef.current && rawT >= 0.8) {
      revealedRef.current = true;
      onRevealUi();
    }

    // Two-stage continuous curve: slow intimate macro glide -> sweeping pull-back & rise
    const pullT = easeInOutCubic(Math.max(0, (rawT - 0.14) / 0.86));
    const macroT = easeInOutCubic(Math.min(1, rawT / 0.38));

    tmpMidPos.lerpVectors(macroPosStart, macroPosMid, macroT);
    introPoseRef.current.pos.lerpVectors(tmpMidPos, finalPos, pullT);
    introPoseRef.current.target.lerpVectors(macroTarget, finalTarget, pullT);

    // Rack focus from lily petals to wide garden clarity
    introPoseRef.current.dofTarget.lerpVectors(macroTarget, finalTarget, pullT);
    introPoseRef.current.dofBokeh = THREE.MathUtils.lerp(3.6, 0.0, Math.pow(pullT, 0.72));

    if (rawT >= 1) {
      introActiveRef.current = false;
      introPoseRef.current.handOffReady = true;
      introPoseRef.current.dofBokeh = 0;
      onFinish();
    }
  });

  return null;
}
