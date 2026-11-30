import React, { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE_WEBGPU from 'three/webgpu';
import { clamp, length, mix, pass, uv, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { InterpolatedLightState } from '../types';

interface WebGpuPostProcessingProps {
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  bloomEnabled: boolean;
  photoMode: boolean;
}

export const WebGpuPostProcessing: React.FC<WebGpuPostProcessingProps> = ({
  lightStateRef,
  bloomEnabled,
  photoMode,
}) => {
  const { gl, scene, camera } = useThree();

  const pipelineObj = useMemo(() => {
    const renderer = gl as unknown as THREE_WEBGPU.Renderer;
    const rp = new THREE_WEBGPU.RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    const sceneColor = scenePass.getTextureNode('output');

    const dist = length(uv().sub(0.5));
    const vig = clamp(dist.mul(1.38).sub(0.32), 0.0, 1.0);
    const vignetteFactor = mix(1.0, 0.72, vig.mul(vig));

    if (bloomEnabled) {
      const bloomPass = bloom(sceneColor, 0.22, 0.65, 0.9);
      const combined = sceneColor.add(bloomPass);
      rp.outputNode = vec4(combined.rgb.mul(vignetteFactor), combined.a);
    } else {
      rp.outputNode = vec4(sceneColor.rgb.mul(vignetteFactor), sceneColor.a);
    }

    return { rp, scenePass };
  }, [gl, scene, camera, bloomEnabled]);

  useEffect(() => {
    return () => {
      pipelineObj.scenePass.dispose();
      pipelineObj.rp.dispose();
    };
  }, [pipelineObj]);

  useFrame(() => {
    const nf = lightStateRef.current.nightFactor;
    const renderer = gl as unknown as { toneMappingExposure: number };
    renderer.toneMappingExposure = THREE_WEBGPU.MathUtils
      ? THREE_WEBGPU.MathUtils.lerp(photoMode ? 0.94 : 0.88, 0.82, nf)
      : (photoMode ? 0.94 : 0.88) * (1 - nf) + 0.82 * nf;

    pipelineObj.rp.render();
  }, 1);

  void vec3;
  return null;
};

export default WebGpuPostProcessing;
