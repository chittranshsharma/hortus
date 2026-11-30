import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { WindSystem } from './WindSystem';
import {
  getCatClearingWeight,
  getGravelPathWeight,
  getSoilBedWeight,
  getTerrainHeight,
} from './terrainHeight';
import { getLoadedTslLibrary, isWebGpuRenderer } from './renderer/RendererFactory';

interface Props {
  wind: WindSystem;
  grassScale: number; // 0.35 .. 1.0 dynamically adjusts count without rebuilding GPU buffers
  uNightFactor: THREE.IUniform<number>;
}

const MAX_LAWN = 1850;
const MAX_MEADOW = 1040;
const MAX_FLOWERS = 300;

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let z = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

function buildClumpGeometry(widthScale = 1, heightScale = 1): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const SEGS = 3;
  const cards = [
    { angle: 0, width: 0.54 * widthScale, height: 0.48 * heightScale },
    { angle: Math.PI * 0.47, width: 0.5 * widthScale, height: 0.45 * heightScale },
  ];

  let vertOffset = 0;
  for (const card of cards) {
    const ca = Math.cos(card.angle);
    const sa = Math.sin(card.angle);

    for (let s = 0; s <= SEGS; s++) {
      const v = s / SEGS;
      const y = v * card.height;
      const curveZ = v * v * 0.05;
      const hw = card.width * 0.5;

      positions.push(-hw * ca - curveZ * sa, y, -hw * sa + curveZ * ca);
      normals.push(-sa, 0.42, ca);
      uvs.push(0, v);

      positions.push(hw * ca - curveZ * sa, y, hw * sa + curveZ * ca);
      normals.push(-sa, 0.42, ca);
      uvs.push(1, v);
    }

    for (let s = 0; s < SEGS; s++) {
      const b = vertOffset + s * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    vertOffset += (SEGS + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeGrassMaterial(
  tex: THREE.Texture,
  wind: WindSystem,
  uNightFactor: THREE.IUniform<number>,
  backlitBoost: number,
  cacheKey: string,
  useWebGpu: boolean
): THREE.MeshStandardMaterial {
  if (useWebGpu) {
    const tsl = getLoadedTslLibrary();
    if (tsl) {
      return tsl.createTslGrassMaterial('#ffffff', tex, wind, uNightFactor, backlitBoost);
    }
  }
  const m = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0,
  });
  m.customProgramCacheKey = () => cacheKey;

  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uWindTime;
    shader.uniforms.uWindField = wind.uWindField;
    shader.uniforms.uWindRings = wind.uWindRings;
    shader.uniforms.uNightFactor = uNightFactor;
    shader.uniforms.uBacklit = { value: backlitBoost };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uWindTime;
        uniform sampler2D uWindField;
        uniform vec4 uWindRings[4];
        varying float vBladeHeight;
        varying float vDistFade;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vBladeHeight = clamp(uv.y, 0.0, 1.0);
        float flex = pow(vBladeHeight, 1.85);
        vDistFade = 1.0;

        #ifdef USE_INSTANCING
          vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float camDist = length(cameraPosition.xz - instPos.xz);
          vDistFade = 1.0 - smoothstep(14.5, 24.0, camDist);
          transformed.y *= mix(0.25, 1.0, vDistFade);

          float windU = clamp((instPos.x / 40.0) * 0.5 + 0.5, 0.0, 1.0);
          float gust = texture2D(uWindField, vec2(windU, 0.5)).r;
          float phase = instPos.x * 0.78 + instPos.z * 1.19;
          float swayX = gust * 0.34 + sin(uWindTime * 1.7 + phase) * 0.06 + sin(uWindTime * 3.1 + phase * 1.7) * 0.024;
          float swayZ = cos(uWindTime * 1.45 + phase * 0.9) * 0.032;

          for (int r = 0; r < 4; r++) {
            vec4 ring = uWindRings[r];
            if (ring.w > 0.01 && ring.z < 2.4) {
              vec2 d = instPos.xz - ring.xy;
              float dist = length(d);
              float radius = ring.z * 3.2;
              float band = exp(-pow((dist - radius) * 1.8, 2.0)) * (1.0 - ring.z / 2.4);
              vec2 dir = dist > 0.01 ? d / dist : vec2(1.0, 0.0);
              swayX += dir.x * band * ring.w * 0.45;
              swayZ += dir.y * band * ring.w * 0.45;
            }
          }

          transformed.x += swayX * flex;
          transformed.z += swayZ * flex;
        #endif
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uNightFactor;
        uniform float uBacklit;
        varying float vBladeHeight;
        varying float vDistFade;
        `
      )
      .replace(
        '#include <alphatest_fragment>',
        /* glsl */ `
        if (vDistFade < 0.06) discard;
        #include <alphatest_fragment>
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float rootAO = mix(0.48, 1.1, pow(vBladeHeight, 0.8));
        diffuseColor.rgb *= rootAO;
        `
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        float tipGlow = pow(vBladeHeight, 1.9) * uBacklit * (1.0 - uNightFactor);
        gl_FragColor.rgb += vec3(0.42, 0.44, 0.14) * tipGlow;
        #include <dithering_fragment>
        `
      );
  };

  return m;
}

/**
 * Pre-allocated GPU-instanced grass & wildflower meadows.
 * Trims height smoothly in the foreground cat clearing so the cat moves unobstructed,
 * while extending across the full 360-degree roamable sanctuary.
 */
export function Grass({ wind, grassScale, uNightFactor }: Props) {
  const { gl } = useThree();
  const lawnMeshRef = useRef<THREE.InstancedMesh>(null!);
  const meadowMeshRef = useRef<THREE.InstancedMesh>(null!);
  const flowerMeshRef = useRef<THREE.InstancedMesh>(null!);
  const actualCountsRef = useRef({ lawn: MAX_LAWN, meadow: MAX_MEADOW, flower: MAX_FLOWERS });

  const lawnGeo = useMemo(() => buildClumpGeometry(1.0, 0.85), []);
  const meadowGeo = useMemo(() => buildClumpGeometry(1.04, 1.05), []);
  const flowerGeo = useMemo(() => {
    const g = new THREE.CircleGeometry(0.025, 6);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const textures = useMemo(() => {
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();

    const prep = (url: string) => {
      const t = loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = aniso;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      return t;
    };

    return {
      lawn: prep('/assets/textures/grass_card/grass_clump.png'),
      meadow: prep('/assets/textures/grass_card/meadow_seed_clump.png'),
    };
  }, [gl]);

  const useWebGpu = isWebGpuRenderer(gl);

  const lawnMat = useMemo(
    () => makeGrassMaterial(textures.lawn, wind, uNightFactor, 0.2, 'hortus-lawn-v3', useWebGpu),
    [textures.lawn, wind, uNightFactor, useWebGpu]
  );
  const meadowMat = useMemo(
    () => makeGrassMaterial(textures.meadow, wind, uNightFactor, 0.3, 'hortus-meadow-v3', useWebGpu),
    [textures.meadow, wind, uNightFactor, useWebGpu]
  );
  const flowerMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.65,
        side: THREE.DoubleSide,
      }),
    []
  );

  useEffect(() => {
    const rng = mulberry32(90210);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const lawnPalette = [
      new THREE.Color('#6f9240'),
      new THREE.Color('#5f8234'),
      new THREE.Color('#7f9e48'),
      new THREE.Color('#54732d'),
    ];
    const meadowPalette = [
      new THREE.Color('#86a24a'),
      new THREE.Color('#76923d'),
      new THREE.Color('#97a852'),
      new THREE.Color('#678538'),
    ];
    const flowerColors = [
      new THREE.Color('#fbf8ec'),
      new THREE.Color('#e08ba6'),
      new THREE.Color('#f4cb42'),
      new THREE.Color('#86b8e8'),
    ];

    if (lawnMeshRef.current) {
      let placed = 0;
      let tries = 0;
      while (placed < MAX_LAWN && tries < MAX_LAWN * 6) {
        tries++;
        const near = rng() < 0.68;
        const x = near ? (rng() - 0.5) * 14.0 : (rng() - 0.5) * 28.0;
        const z = near ? -9.5 + rng() * 14.5 : -13.0 + rng() * 22.0;

        // Keep out of cottage interior & stone wall footing
        if (x > 2.6 && x < 6.4 && z < -4.2 && z > -7.8) continue;
        if (Math.abs(z + 5.1) < 0.42 && x > -4.5 && x < 3.5 && Math.abs(x + 1.85) > 0.7) continue;
        if (getGravelPathWeight(x, z) > 0.28) continue;

        const soil = getSoilBedWeight(x, z);
        if (soil > 0.54 && rng() < 0.88) continue;

        const clearing = getCatClearingWeight(x, z);
        // Short velvety mown clover turf inside the cat clearing!
        const heightMod =
          clearing > 0.2
            ? THREE.MathUtils.lerp(0.68, 0.28, clearing) + rng() * 0.1
            : 0.68 + rng() * 0.46;

        const y = getTerrainHeight(x, z) - 0.025;
        dummy.position.set(x, y, z);
        dummy.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
        dummy.scale.set(0.85 + rng() * 0.45, heightMod, 0.85 + rng() * 0.45);
        dummy.updateMatrix();
        lawnMeshRef.current.setMatrixAt(placed, dummy.matrix);

        const base = lawnPalette[Math.floor(rng() * lawnPalette.length)];
        color.copy(base).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.08);
        lawnMeshRef.current.setColorAt(placed, color);
        placed++;
      }
      actualCountsRef.current.lawn = placed;
      lawnMeshRef.current.count = Math.round(placed * grassScale);
      lawnMeshRef.current.instanceMatrix.needsUpdate = true;
      if (lawnMeshRef.current.instanceColor) lawnMeshRef.current.instanceColor.needsUpdate = true;
    }

    if (meadowMeshRef.current) {
      let placed = 0;
      let tries = 0;
      while (placed < MAX_MEADOW && tries < MAX_MEADOW * 8) {
        tries++;
        const x = (rng() - 0.45) * 18.0;
        const z = -10.5 + rng() * 15.5;
        if (x > 2.6 && x < 6.4 && z < -4.2 && z > -7.8) continue;
        if (getGravelPathWeight(x, z) > 0.25) continue;
        if (getCatClearingWeight(x, z) > 0.18) continue; // Keep cat area clean & open
        const soil = getSoilBedWeight(x, z);
        if (soil > 0.62 && rng() < 0.85) continue;

        const nearBorder = soil > 0.12 || z < -2.4 || x < -0.9 || Math.abs(x) > 3.2;
        if (!nearBorder && rng() < 0.78) continue;

        const y = getTerrainHeight(x, z) - 0.03;
        const s = 0.75 + rng() * 0.52;
        dummy.position.set(x, y, z);
        dummy.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
        dummy.scale.set(s * 0.9, s * (0.85 + rng() * 0.3), s * 0.9);
        dummy.updateMatrix();
        meadowMeshRef.current.setMatrixAt(placed, dummy.matrix);

        const base = meadowPalette[Math.floor(rng() * meadowPalette.length)];
        color.copy(base).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.08);
        meadowMeshRef.current.setColorAt(placed, color);
        placed++;
      }
      actualCountsRef.current.meadow = placed;
      meadowMeshRef.current.count = Math.round(placed * grassScale);
      meadowMeshRef.current.instanceMatrix.needsUpdate = true;
      if (meadowMeshRef.current.instanceColor) meadowMeshRef.current.instanceColor.needsUpdate = true;
    }

    if (flowerMeshRef.current) {
      let placed = 0;
      let tries = 0;
      while (placed < MAX_FLOWERS && tries < MAX_FLOWERS * 8) {
        tries++;
        const x = (rng() - 0.45) * 14.0;
        const z = -9.5 + rng() * 13.0;
        if (x > 2.6 && x < 6.4 && z < -4.2 && z > -7.8) continue;
        if (getGravelPathWeight(x, z) > 0.28) continue;
        if (getSoilBedWeight(x, z) > 0.52) continue;
        if (getCatClearingWeight(x, z) > 0.35) continue;

        const y = getTerrainHeight(x, z) + 0.08 + rng() * 0.12;
        dummy.position.set(x, y, z);
        dummy.rotation.set((rng() - 0.5) * 0.5, rng() * Math.PI * 2, (rng() - 0.5) * 0.5);
        dummy.scale.setScalar(0.65 + rng() * 0.7);
        dummy.updateMatrix();
        flowerMeshRef.current.setMatrixAt(placed, dummy.matrix);

        const fc = flowerColors[Math.floor(rng() * flowerColors.length)];
        flowerMeshRef.current.setColorAt(placed, fc);
        placed++;
      }
      actualCountsRef.current.flower = placed;
      flowerMeshRef.current.count = Math.round(placed * grassScale);
      flowerMeshRef.current.instanceMatrix.needsUpdate = true;
      if (flowerMeshRef.current.instanceColor) flowerMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, []);

  useEffect(() => {
    if (lawnMeshRef.current) {
      lawnMeshRef.current.count = Math.round(actualCountsRef.current.lawn * grassScale);
    }
    if (meadowMeshRef.current) {
      meadowMeshRef.current.count = Math.round(actualCountsRef.current.meadow * grassScale);
    }
    if (flowerMeshRef.current) {
      flowerMeshRef.current.count = Math.round(actualCountsRef.current.flower * grassScale);
    }
  }, [grassScale]);

  useEffect(() => {
    return () => {
      lawnGeo.dispose();
      meadowGeo.dispose();
      flowerGeo.dispose();
      textures.lawn.dispose();
      textures.meadow.dispose();
      lawnMat.dispose();
      meadowMat.dispose();
      flowerMat.dispose();
    };
  }, [lawnGeo, meadowGeo, flowerGeo, textures, lawnMat, meadowMat, flowerMat]);

  return (
    <>
      <instancedMesh
        ref={lawnMeshRef}
        args={[lawnGeo, lawnMat, MAX_LAWN]}
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={meadowMeshRef}
        args={[meadowGeo, meadowMat, MAX_MEADOW]}
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={flowerMeshRef}
        args={[flowerGeo, flowerMat, MAX_FLOWERS]}
        receiveShadow
        frustumCulled={false}
      />
    </>
  );
}
