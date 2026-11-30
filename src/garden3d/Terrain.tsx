import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  getGravelPathWeight,
  getMossWeight,
  getSoilBedWeight,
  getTerrainHeight,
} from './terrainHeight';
import { getLoadedTslLibrary, isWebGpuRenderer } from './renderer/RendererFactory';
import type { InterpolatedLightState } from './types';

interface TerrainProps {
  wetnessRef: React.MutableRefObject<number>;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  plantHighlightRef?: React.MutableRefObject<number>;
}

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let z = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function Terrain({ wetnessRef, lightStateRef, plantHighlightRef }: TerrainProps) {
  const { gl } = useThree();

  const geo = useMemo(() => {
    // Tight 24x24m garden sanctuary plot with higher vertex density near flowers and zero wasted outer flats
    const g = new THREE.PlaneGeometry(24, 24, 112, 112);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) - 1.5;
      pos.setZ(i, z);
      pos.setY(i, getTerrainHeight(x, z));

      const soil = getSoilBedWeight(x, z);
      const path = getGravelPathWeight(x, z) * (1 - soil * 0.8);
      const moss = Math.min(1, getMossWeight(x, z) + Math.max(0, (Math.hypot(x, z + 1.5) - 6.2) * 0.18));
      colors[i * 3] = soil;
      colors[i * 3 + 1] = path;
      colors[i * 3 + 2] = moss;
    }

    pos.needsUpdate = true;
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, []);

  const wetnessUniform = useMemo(() => ({ value: 0 }), []);
  const plantHighlightUniform = useMemo(() => ({ value: 0 }), []);

  const textures = useMemo(() => {
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();

    const prep = (url: string, rep: number, srgb: boolean) => {
      const t = loader.load(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rep, rep);
      t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };

    return {
      grassDiff: prep('/assets/textures/leafy_grass/diffuse.jpg', 9, true),
      grassNorm: prep('/assets/textures/leafy_grass/normal.jpg', 9, false),
      grassRough: prep('/assets/textures/leafy_grass/roughness.jpg', 9, false),
      soilDiff: prep('/assets/textures/brown_mud_leaves_01/diffuse.jpg', 9, true),
      soilRough: prep('/assets/textures/brown_mud_leaves_01/roughness.jpg', 9, false),
      gravelDiff: prep('/assets/textures/sandy_gravel_02/diffuse.jpg', 9, true),
    };
  }, [gl]);

  const mat = useMemo(() => {
    if (isWebGpuRenderer(gl)) {
      const tsl = getLoadedTslLibrary();
      if (tsl) {
        return tsl.createTslTerrainMaterial(
          textures.grassDiff,
          textures.grassNorm,
          textures.grassRough,
          textures.soilDiff,
          textures.soilRough,
          textures.gravelDiff,
          wetnessUniform,
          plantHighlightUniform
        );
      }
    }

    const m = new THREE.MeshStandardMaterial({
      map: textures.grassDiff,
      normalMap: textures.grassNorm,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.grassRough,
      roughness: 0.92,
      metalness: 0,
      vertexColors: true,
    });
    m.customProgramCacheKey = () => 'hortus-terrain-v3';

    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSoilDiff = { value: textures.soilDiff };
      shader.uniforms.uSoilRough = { value: textures.soilRough };
      shader.uniforms.uGravelDiff = { value: textures.gravelDiff };
      shader.uniforms.uWetness = wetnessUniform;
      shader.uniforms.uPlantHighlight = plantHighlightUniform;

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform sampler2D uSoilDiff;
          uniform sampler2D uSoilRough;
          uniform sampler2D uGravelDiff;
          uniform float uWetness;
          uniform float uPlantHighlight;
          `
        )
        .replace('#include <color_fragment>', '')
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          vec4 grassCol = texture2D(map, vMapUv);
          vec4 soilCol = texture2D(uSoilDiff, vMapUv * 1.45);
          vec4 gravelCol = texture2D(uGravelDiff, vMapUv * 1.3);

          float wSoil = clamp(vColor.r, 0.0, 1.0);
          float wPath = clamp(vColor.g, 0.0, 1.0);
          float wMoss = clamp(vColor.b, 0.0, 1.0);

          vec3 darkLoam = soilCol.rgb * vec3(0.68, 0.60, 0.54);
          float stemWet = smoothstep(0.55, 0.95, wSoil) * 0.25 + uWetness * (0.28 * wSoil + 0.14);
          darkLoam *= (1.0 - clamp(stemWet, 0.0, 0.45));

          vec3 blended = mix(grassCol.rgb * vec3(0.84, 0.92, 0.72), darkLoam, wSoil);
          blended = mix(blended, gravelCol.rgb * (1.0 - uWetness * 0.2), wPath);
          blended = mix(blended, blended * vec3(0.76, 0.88, 0.62), wMoss * 0.48 * (1.0 - wPath));

          // Soft fertile soil highlight when Plant tool is active
          float validSoilGlow = smoothstep(0.16, 0.45, wSoil) * (1.0 - smoothstep(0.18, 0.35, wPath));
          blended += vec3(0.18, 0.32, 0.1) * validSoilGlow * uPlantHighlight;

          diffuseColor.rgb *= blended;
          `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          float roughnessFactor = roughness;
          vec4 texelRoughness = texture2D(roughnessMap, vRoughnessMapUv);
          vec4 soilRoughVal = texture2D(uSoilRough, vRoughnessMapUv * 1.45);
          float rCombined = mix(texelRoughness.g, soilRoughVal.g, clamp(vColor.r, 0.0, 1.0));
          rCombined = mix(rCombined, rCombined * 0.55, clamp(uWetness * (0.6 * vColor.r + 0.25), 0.0, 0.65));
          roughnessFactor *= rCombined;
          `
        );
    };

    return m;
  }, [gl, textures, wetnessUniform, plantHighlightUniform]);

  useFrame(() => {
    wetnessUniform.value = Math.max(
      wetnessRef.current,
      lightStateRef.current.morningDew * 0.35
    );
    const goalHighlight = plantHighlightRef?.current ?? 0;
    plantHighlightUniform.value += (goalHighlight - plantHighlightUniform.value) * 0.14;
  });

  useEffect(() => {
    return () => {
      geo.dispose();
      Object.values(textures).forEach((t) => t.dispose());
      mat.dispose();
    };
  }, [geo, textures, mat]);

  return (
    <group>
      <mesh geometry={geo} material={mat} receiveShadow />
      <SoilBedDetails />
    </group>
  );
}

function SoilBedDetails() {
  const pebbleRef = useRef<THREE.InstancedMesh>(null);
  const mulchRef = useRef<THREE.InstancedMesh>(null);
  const petalRef = useRef<THREE.InstancedMesh>(null);

  const pebbleGeo = useMemo(() => new THREE.DodecahedronGeometry(0.022, 1), []);
  const mulchGeo = useMemo(() => new THREE.BoxGeometry(0.036, 0.008, 0.016), []);
  const fallenPetalGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.02, 0.02, 0.018, 0.06, 0, 0.085);
    shape.bezierCurveTo(-0.018, 0.06, -0.02, 0.02, 0, 0);
    const g = new THREE.ShapeGeometry(shape, 6);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const pebbleMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#7a7165', roughness: 0.85 }),
    []
  );
  const mulchMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#4c3423', roughness: 0.94 }),
    []
  );
  const fallenPetalMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f5efe0',
        roughness: 0.45,
        side: THREE.DoubleSide,
      }),
    []
  );

  useEffect(() => {
    const rng = mulberry32(4141);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    const populate = (
      mesh: THREE.InstancedMesh | null,
      total: number,
      mode: 'pebble' | 'mulch' | 'petal'
    ) => {
      if (!mesh) return;
      let count = 0;
      let tries = 0;
      while (count < total && tries < total * 8) {
        tries++;
        const x = (rng() - 0.4) * 5.2;
        const z = -4.5 + rng() * 6.2;
        const bed = getSoilBedWeight(x, z);
        const path = getGravelPathWeight(x, z);
        if (mode === 'pebble' && bed < 0.3 && path < 0.35) continue;
        if (mode === 'mulch' && bed < 0.45) continue;
        if (mode === 'petal' && bed < 0.55) continue;

        const y = getTerrainHeight(x, z) + (mode === 'petal' ? 0.008 : 0.005);
        dummy.position.set(x, y, z);
        dummy.rotation.set(
          (rng() - 0.5) * 0.25,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.25
        );
        const s =
          mode === 'pebble'
            ? 0.55 + rng() * 0.95
            : mode === 'mulch'
            ? 0.7 + rng() * 0.85
            : 0.85 + rng() * 0.45;
        dummy.scale.set(s * (0.8 + rng() * 0.5), s * (0.6 + rng() * 0.5), s);
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);

        if (mode === 'pebble') {
          col.setHSL(0.08 + rng() * 0.04, 0.1 + rng() * 0.1, 0.36 + rng() * 0.18);
          mesh.setColorAt(count, col);
        } else if (mode === 'mulch') {
          col.setHSL(0.06, 0.32, 0.16 + rng() * 0.12);
          mesh.setColorAt(count, col);
        }
        count++;
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    populate(pebbleRef.current, 140, 'pebble');
    populate(mulchRef.current, 180, 'mulch');
    populate(petalRef.current, 24, 'petal');
  }, []);

  useEffect(() => {
    return () => {
      pebbleGeo.dispose();
      mulchGeo.dispose();
      fallenPetalGeo.dispose();
      pebbleMat.dispose();
      mulchMat.dispose();
      fallenPetalMat.dispose();
    };
  }, [pebbleGeo, mulchGeo, fallenPetalGeo, pebbleMat, mulchMat, fallenPetalMat]);

  return (
    <>
      <instancedMesh ref={pebbleRef} args={[pebbleGeo, pebbleMat, 140]} receiveShadow />
      <instancedMesh ref={mulchRef} args={[mulchGeo, mulchMat, 180]} receiveShadow />
      <instancedMesh ref={petalRef} args={[fallenPetalGeo, fallenPetalMat, 24]} receiveShadow />
    </>
  );
}
