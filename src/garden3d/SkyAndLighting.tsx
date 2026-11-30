import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TimePresetId } from '../config';
import { isWebGpuRenderer } from './renderer/RendererFactory';
import type { InterpolatedLightState } from './types';

interface Props {
  preset: TimePresetId;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  uNightFactor: THREE.IUniform<number>;
  shadowMapSize: number;
  cloudDrift?: boolean;
  arActive?: boolean;
  onHdriReady?: () => void;
}

interface PresetValues {
  elevation: number;
  azimuth: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  envIntensity: number;
  bgIntensity: number;
  exposure: number;
  fogColor: THREE.Color;
  fogDensity: number;
  nightFactor: number;
  fireflyAlpha: number;
  morningDew: number;
  windowGlow: number;
  shaftAlpha: number;
}

const PRESET_MAP: Record<TimePresetId, PresetValues> = {
  morning: {
    elevation: 15,
    azimuth: 108, // low cool sun from east/opposite side
    sunColor: new THREE.Color('#dceeff'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#cbe2f7'),
    hemiGround: new THREE.Color('#32452b'),
    hemiIntensity: 0.48,
    envIntensity: 0.78,
    bgIntensity: 0.88,
    exposure: 0.88,
    fogColor: new THREE.Color('#5a6e66'),
    fogDensity: 0.022,
    nightFactor: 0.0,
    fireflyAlpha: 0.0,
    morningDew: 1.0,
    windowGlow: 0.0,
    shaftAlpha: 0.11,
  },
  afternoon: {
    elevation: 23,
    azimuth: 218, // warm 4 PM late-afternoon sun
    sunColor: new THREE.Color('#ffe5b4'),
    sunIntensity: 2.95,
    hemiSky: new THREE.Color('#b8cde0'),
    hemiGround: new THREE.Color('#2c3d1e'),
    hemiIntensity: 0.36,
    envIntensity: 0.84,
    bgIntensity: 0.9,
    exposure: 0.88,
    fogColor: new THREE.Color('#475438'),
    fogDensity: 0.014,
    nightFactor: 0.0,
    fireflyAlpha: 0.0,
    morningDew: 0.0,
    windowGlow: 0.0,
    shaftAlpha: 0.14,
  },
  evening: {
    elevation: 6.5,
    azimuth: 244, // long amber-rose shadows
    sunColor: new THREE.Color('#ff8e52'),
    sunIntensity: 1.75,
    hemiSky: new THREE.Color('#a47a8c'),
    hemiGround: new THREE.Color('#2a211b'),
    hemiIntensity: 0.32,
    envIntensity: 0.46,
    bgIntensity: 0.42,
    exposure: 0.78,
    fogColor: new THREE.Color('#583d3d'),
    fogDensity: 0.022,
    nightFactor: 0.36,
    fireflyAlpha: 0.65,
    morningDew: 0.0,
    windowGlow: 0.45,
    shaftAlpha: 0.06,
  },
  night: {
    elevation: 36,
    azimuth: 202, // cool blue moonlight
    sunColor: new THREE.Color('#8bb0f2'),
    sunIntensity: 0.92,
    hemiSky: new THREE.Color('#263864'),
    hemiGround: new THREE.Color('#0c1219'),
    hemiIntensity: 0.28,
    envIntensity: 0.14,
    bgIntensity: 0.06,
    exposure: 0.74,
    fogColor: new THREE.Color('#0d1424'),
    fogDensity: 0.025,
    nightFactor: 1.0,
    fireflyAlpha: 1.0,
    morningDew: 0.2,
    windowGlow: 1.0,
    shaftAlpha: 0.0,
  },
};

export function SkyAndLighting({
  preset,
  lightStateRef,
  uNightFactor,
  shadowMapSize,
  cloudDrift = true,
  arActive = false,
  onHdriReady,
}: Props) {
  const { scene, gl } = useThree();
  const sunRef = useRef<THREE.DirectionalLight>(null!);
  const hemiRef = useRef<THREE.HemisphereLight>(null!);
  const moonGlowRef = useRef<THREE.PointLight>(null!);
  const cottageGlowRef = useRef<THREE.PointLight>(null!);
  const envTexRef = useRef<THREE.Texture | null>(null);
  const shaftMatRef = useRef<THREE.MeshBasicMaterial>(null!);
  const starsMatRef = useRef<THREE.PointsMaterial>(null!);
  const moonMeshRef = useRef<THREE.Mesh>(null!);

  // Mutable current state for smooth 2-second interpolation (zero React re-renders, zero allocations)
  const currRef = useRef({
    elevation: PRESET_MAP.afternoon.elevation,
    azimuth: PRESET_MAP.afternoon.azimuth,
    sunColor: PRESET_MAP.afternoon.sunColor.clone(),
    sunIntensity: PRESET_MAP.afternoon.sunIntensity,
    hemiSky: PRESET_MAP.afternoon.hemiSky.clone(),
    hemiGround: PRESET_MAP.afternoon.hemiGround.clone(),
    hemiIntensity: PRESET_MAP.afternoon.hemiIntensity,
    envIntensity: PRESET_MAP.afternoon.envIntensity,
    bgIntensity: PRESET_MAP.afternoon.bgIntensity,
    exposure: PRESET_MAP.afternoon.exposure,
    fogColor: PRESET_MAP.afternoon.fogColor.clone(),
    fogDensity: PRESET_MAP.afternoon.fogDensity,
    nightFactor: 0,
    fireflyAlpha: 0,
    morningDew: 0,
    windowGlow: 0,
    shaftAlpha: PRESET_MAP.afternoon.shaftAlpha,
  });

  const fogObj = useMemo(() => new THREE.FogExp2('#475438', 0.014), []);
  const tmpSpherical = useMemo(() => new THREE.Spherical(24, 1, 1), []);
  const tmpSunVec = useMemo(() => new THREE.Vector3(), []);

  // Attach single FogExp2 object once
  useEffect(() => {
    scene.fog = fogObj;
    return () => {
      scene.fog = null;
    };
  }, [scene, fogObj]);

  // Load real CC0 HDRI (PMREM on WebGL2, native EquirectangularReflectionMapping on WebGPU)
  useEffect(() => {
    let disposed = false;
    const useWebGpu = isWebGpuRenderer(gl);
    const pmrem = useWebGpu ? null : new THREE.PMREMGenerator(gl);
    pmrem?.compileEquirectangularShader();

    const loader = new RGBELoader();
    loader.load(
      '/assets/hdri/garden_nook_2k.hdr',
      (hdr) => {
        if (disposed) {
          hdr.dispose();
          return;
        }
        if (pmrem) {
          const envRT = pmrem.fromEquirectangular(hdr);
          hdr.dispose();
          pmrem.dispose();
          if (envTexRef.current) envTexRef.current.dispose();
          envTexRef.current = envRT.texture;
        } else {
          hdr.mapping = THREE.EquirectangularReflectionMapping;
          if (envTexRef.current) envTexRef.current.dispose();
          envTexRef.current = hdr;
        }
        scene.environment = envTexRef.current;
        scene.background = envTexRef.current;
        scene.backgroundBlurriness = 0.055;
        onHdriReady?.();
      },
      undefined,
      () => {
        pmrem?.dispose();
        onHdriReady?.();
      }
    );

    return () => {
      disposed = true;
      if (envTexRef.current) {
        envTexRef.current.dispose();
        envTexRef.current = null;
      }
      scene.environment = null;
      scene.background = null;
    };
  }, [gl, scene, onHdriReady]);

  // Starfield geometry for Night sky
  const starGeo = useMemo(() => {
    const count = 420;
    const pos = new Float32Array(count * 3);
    let seed = 7719;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = rand() * Math.PI * 0.42; // upper sky dome
      const r = 68;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi) + 4;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  const shaftTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(255, 240, 195, 0.32)');
    grad.addColorStop(0.6, 'rgba(255, 224, 155, 0.12)');
    grad.addColorStop(1, 'rgba(255, 210, 120, 0)');
    ctx.fillStyle = grad;
    for (let x = 0; x < 64; x++) {
      const u = x / 63;
      const edge = Math.sin(u * Math.PI);
      ctx.globalAlpha = edge * edge;
      ctx.fillRect(x, 0, 1, 256);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);

  useEffect(() => {
    return () => {
      starGeo.dispose();
      shaftTex.dispose();
    };
  }, [starGeo, shaftTex]);

  useFrame(({ clock }, dt) => {
    if (arActive) return;
    const target = PRESET_MAP[preset];
    const c = currRef.current;
    const safeDt = Math.min(dt, 0.05);
    // ~2s smooth exponential interpolation across all states
    const k = 1 - Math.exp(-safeDt * 2.1);

    c.elevation += (target.elevation - c.elevation) * k;
    c.azimuth += (target.azimuth - c.azimuth) * k;
    c.sunColor.lerp(target.sunColor, k);
    c.sunIntensity += (target.sunIntensity - c.sunIntensity) * k;
    c.hemiSky.lerp(target.hemiSky, k);
    c.hemiGround.lerp(target.hemiGround, k);
    c.hemiIntensity += (target.hemiIntensity - c.hemiIntensity) * k;
    c.envIntensity += (target.envIntensity - c.envIntensity) * k;
    c.bgIntensity += (target.bgIntensity - c.bgIntensity) * k;
    c.exposure += (target.exposure - c.exposure) * k;
    c.fogColor.lerp(target.fogColor, k);
    c.fogDensity += (target.fogDensity - c.fogDensity) * k;
    c.nightFactor += (target.nightFactor - c.nightFactor) * k;
    c.fireflyAlpha += (target.fireflyAlpha - c.fireflyAlpha) * k;
    c.morningDew += (target.morningDew - c.morningDew) * k;
    c.windowGlow += (target.windowGlow - c.windowGlow) * k;
    c.shaftAlpha += (target.shaftAlpha - c.shaftAlpha) * k;

    // Publish interpolated values to shared refs/uniforms without triggering React renders
    lightStateRef.current.nightFactor = c.nightFactor;
    lightStateRef.current.fireflyAlpha = c.fireflyAlpha;
    lightStateRef.current.morningDew = c.morningDew;
    lightStateRef.current.windowGlow = c.windowGlow;
    lightStateRef.current.targetPreset = preset;
    uNightFactor.value = c.nightFactor;

    const t = clock.getElapsedTime();
    const cloudMod = cloudDrift ? 0.92 + 0.08 * Math.sin(t * 0.16) : 1.0;

    scene.environmentIntensity = c.envIntensity * (0.94 + 0.06 * cloudMod);
    scene.backgroundIntensity = c.bgIntensity;
    gl.toneMappingExposure = c.exposure;
    fogObj.color.copy(c.fogColor);
    fogObj.density = c.fogDensity;

    tmpSpherical.set(
      24,
      THREE.MathUtils.degToRad(90 - c.elevation),
      THREE.MathUtils.degToRad(c.azimuth)
    );
    tmpSunVec.setFromSpherical(tmpSpherical);

    if (sunRef.current) {
      sunRef.current.position.copy(tmpSunVec);
      sunRef.current.color.copy(c.sunColor);
      sunRef.current.intensity = c.sunIntensity * cloudMod;
    }

    if (hemiRef.current) {
      hemiRef.current.color.copy(c.hemiSky);
      hemiRef.current.groundColor.copy(c.hemiGround);
      hemiRef.current.intensity = c.hemiIntensity;
    }

    if (moonGlowRef.current) {
      moonGlowRef.current.intensity = c.nightFactor * 0.85;
    }
    if (cottageGlowRef.current) {
      cottageGlowRef.current.intensity = c.windowGlow * 2.2;
    }

    if (shaftMatRef.current) {
      shaftMatRef.current.opacity =
        c.shaftAlpha * cloudMod * (0.85 + 0.15 * Math.sin(t * 0.45));
      shaftMatRef.current.visible = c.shaftAlpha > 0.005;
    }

    if (starsMatRef.current) {
      const starOp = Math.max(0, (c.nightFactor - 0.35) / 0.65);
      starsMatRef.current.opacity = starOp * (0.78 + 0.22 * Math.sin(t * 1.4));
    }

    if (moonMeshRef.current) {
      moonMeshRef.current.visible = c.nightFactor > 0.25;
      moonMeshRef.current.position.set(-14, 24, -46);
    }
  });

  return (
    <>
      <directionalLight
        ref={sunRef}
        position={[-12, 10, -16]}
        color="#ffe5b4"
        intensity={2.95}
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-near={1}
        shadow-camera-far={44}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />

      <hemisphereLight ref={hemiRef} args={['#b8cde0', '#2c3d1e', 0.36]} />

      {/* Gentle blue-silver moon glow on lilies at night */}
      <pointLight
        ref={moonGlowRef}
        position={[0.7, 2.2, 0.4]}
        color="#9dbfff"
        intensity={0}
        distance={7}
        decay={2}
      />

      {/* Warm cottage interior light spilling from window at evening & night */}
      <pointLight
        ref={cottageGlowRef}
        position={[3.2, 1.8, -3.9]}
        color="#ffba68"
        intensity={0}
        distance={9}
        decay={2}
      />

      {/* Starry sky dome */}
      <points geometry={starGeo} frustumCulled={false}>
        <pointsMaterial
          ref={starsMatRef}
          color="#e8f0ff"
          size={0.34}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
        />
      </points>

      {/* Soft crescent-like night moon */}
      <mesh ref={moonMeshRef} position={[-14, 24, -46]} visible={false}>
        <sphereGeometry args={[1.4, 16, 12]} />
        <meshBasicMaterial color="#e4eeff" />
      </mesh>

      {/* Volumetric sun shafts filtering through the upper-left tree canopy */}
      <group position={[-0.35, 1.9, -1.6]} rotation={[0.15, 0.25, -0.58]}>
        <mesh>
          <planeGeometry args={[1.35, 3.6]} />
          <meshBasicMaterial
            ref={shaftMatRef}
            map={shaftTex}
            transparent
            opacity={0.14}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </>
  );
}
