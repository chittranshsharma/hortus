import React, { Suspense, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  EffectComposer,
  Bloom,
  Vignette,
  Noise,
  SMAA,
  DepthOfField,
  HueSaturation,
} from '@react-three/postprocessing';
import { BlendFunction } from 'postprocessing';
import { isWebGpuRenderer } from './renderer/RendererFactory';
import type { InterpolatedLightState, QualityTier } from './types';
import type { IntroPoseState } from './CinematicIntro';

const LazyWebGpuPostProcessing = React.lazy(() => import('./webgpu/WebGpuPostProcessing'));

interface Props {
  quality: QualityTier;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  holdTargetRef: React.MutableRefObject<THREE.Vector3 | null>;
  introActiveRef?: React.MutableRefObject<boolean>;
  introPoseRef?: React.MutableRefObject<IntroPoseState>;
  photoMode: boolean;
}

export function PostProcessing({
  quality,
  lightStateRef,
  holdTargetRef,
  introActiveRef,
  introPoseRef,
  photoMode,
}: Props) {
  const { gl } = useThree();
  const [focusActive, setFocusActive] = useState(false);
  const bloomRef = useRef<{ intensity: number } | null>(null);
  const dofRef = useRef<{ bokehScale: number; target?: THREE.Vector3 } | null>(null);
  const hueRef = useRef<{ hue: number } | null>(null);
  const vignetteRef = useRef<{ darkness: number } | null>(null);

  useFrame(() => {
    const night = lightStateRef.current.nightFactor;
    const holding = holdTargetRef.current !== null;
    const introActive = Boolean(introActiveRef?.current);
    const needsFocus = holding || introActive || photoMode;
    if (needsFocus !== focusActive) setFocusActive(needsFocus);

    if (bloomRef.current) {
      bloomRef.current.intensity = 0.24 + night * 0.22;
    }
    if (hueRef.current) {
      hueRef.current.hue = night * -0.025;
    }
    if (vignetteRef.current) {
      vignetteRef.current.darkness = 0.3 + night * 0.2;
    }
    if (dofRef.current) {
      if (introActive && introPoseRef) {
        dofRef.current.bokehScale = introPoseRef.current.dofBokeh;
        dofRef.current.target = introPoseRef.current.dofTarget;
      } else {
        const goalBokeh = holding ? 2.9 : photoMode ? 1.4 : 0.0;
        dofRef.current.bokehScale += (goalBokeh - dofRef.current.bokehScale) * 0.14;
        if (holdTargetRef.current) {
          dofRef.current.target = holdTargetRef.current;
        }
      }
    }
  });

  if (!quality.postProcessing) return null;

  if (isWebGpuRenderer(gl)) {
    return (
      <Suspense fallback={null}>
        <LazyWebGpuPostProcessing
          lightStateRef={lightStateRef}
          bloomEnabled={quality.bloom}
          photoMode={photoMode}
        />
      </Suspense>
    );
  }

  return (
    <EffectComposer multisampling={0}>
      <SMAA />

      {quality.bloom ? (
        <Bloom
          ref={bloomRef as never}
          intensity={0.24}
          luminanceThreshold={0.9}
          luminanceSmoothing={0.55}
          mipmapBlur
        />
      ) : (
        <></>
      )}

      {quality.dof && focusActive ? (
        <DepthOfField
          ref={dofRef as never}
          focusDistance={0.032}
          focalLength={0.032}
          bokehScale={0}
        />
      ) : (
        <></>
      )}

      <HueSaturation ref={hueRef as never} saturation={0.05} hue={0} />

      <Noise
        premultiply
        blendFunction={BlendFunction.SOFT_LIGHT}
        opacity={0.02}
      />

      <Vignette
        ref={vignetteRef as never}
        offset={0.44}
        darkness={0.3}
        blendFunction={BlendFunction.NORMAL}
      />
    </EffectComposer>
  );
}
