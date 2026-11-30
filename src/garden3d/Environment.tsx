import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import type { WindSystem } from './WindSystem';
import { getTerrainHeight } from './terrainHeight';
import { getLoadedTslLibrary, isWebGpuRenderer } from './renderer/RendererFactory';
import type { InterpolatedLightState } from './types';

const MODEL_PATHS = {
  shrub3: '/assets/models/shrub_03/optimized.glb',
  fern: '/assets/models/fern_02/optimized.glb',
  celandine: '/assets/models/celandine_01/optimized.glb',
  sorrel: '/assets/models/shrub_sorrel_01/shrub_sorrel_01_1k.gltf',
  periwinkle: '/assets/models/periwinkle_plant/optimized.glb',
  bench: '/assets/models/painted_wooden_bench/painted_wooden_bench_1k.gltf',
  wateringCan: '/assets/models/watering_can_metal_01/watering_can_metal_01_1k.gltf',
  empodium: '/assets/models/flower_empodium/flower_empodium_1k.gltf',
  bermudaGrass: '/assets/models/grass_bermuda_01/grass_bermuda_01_1k.gltf',
  meadowGrass: '/assets/models/grass_medium_02/grass_medium_02_1k.gltf',
} as const;

Object.values(MODEL_PATHS).forEach((p) => useGLTF.preload(p));

function usePbrMaterial(
  basePath: string,
  repeat: [number, number],
  roughness = 0.9,
  normalScale = 1.0,
  hasAo = false
) {
  const { gl } = useThree();

  const mat = useMemo(() => {
    const aniso = Math.min(4, gl.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();

    const prep = (url: string, srgb = false) => {
      const tex = loader.load(url);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat[0], repeat[1]);
      tex.anisotropy = aniso;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return tex;
    };

    const map = prep(`${basePath}/diffuse.jpg`, true);
    const normalMap = prep(`${basePath}/normal.jpg`, false);
    const roughnessMap = prep(`${basePath}/roughness.jpg`, false);
    const aoMap = hasAo ? prep(`${basePath}/ao.jpg`, false) : undefined;

    return new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap,
      aoMap,
      aoMapIntensity: hasAo ? 0.65 : 0,
      roughness,
      metalness: 0,
    });
  }, [basePath, gl, hasAo, normalScale, repeat[0], repeat[1], roughness]);

  useEffect(() => {
    return () => {
      mat.map?.dispose();
      mat.normalMap?.dispose();
      mat.roughnessMap?.dispose();
      mat.aoMap?.dispose();
      mat.dispose();
    };
  }, [mat]);

  return mat;
}

/**
 * Mature overhanging cottage tree + lush layered garden hedge & distant trees
 * built from Poly Haven tree_small_02 bark & leaf cards (zero bare background ground).
 */
function TreeAndHedgeBackdrop({ wind }: { wind: WindSystem }) {
  const { gl } = useThree();
  const treeLeafRef = useRef<THREE.InstancedMesh>(null!);
  const hedgeLeafRef = useRef<THREE.InstancedMesh>(null!);

  const treeTextures = useMemo(() => {
    const aniso = Math.min(4, gl.capabilities.getMaxAnisotropy());
    const loader = new THREE.TextureLoader();

    const prepBark = (u: string, srgb = false) => {
      const t = loader.load(u);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 6);
      t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };

    const barkMap = prepBark('/assets/textures/tree/bark_albedo.jpg', true);
    const barkNormal = prepBark('/assets/textures/tree/bark_normal.jpg');
    const barkRough = prepBark('/assets/textures/tree/bark_roughness.jpg');

    const twigMap = loader.load('/assets/textures/tree/twig_albedo.png');
    twigMap.colorSpace = THREE.SRGBColorSpace;
    twigMap.anisotropy = aniso;

    const twigNormal = loader.load('/assets/textures/tree/twig_normal.png');
    twigNormal.anisotropy = aniso;

    return { barkMap, barkNormal, barkRough, twigMap, twigNormal };
  }, [gl]);

  const barkMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: treeTextures.barkMap,
        normalMap: treeTextures.barkNormal,
        roughnessMap: treeTextures.barkRough,
        roughness: 0.92,
        metalness: 0,
      }),
    [treeTextures]
  );

  const makeFoliageMat = (emissiveStrength: number) => {
    if (isWebGpuRenderer(gl)) {
      const tsl = getLoadedTslLibrary();
      if (tsl) {
        return tsl.createTslFoliageMaterial(
          treeTextures.twigMap,
          treeTextures.twigNormal,
          wind,
          emissiveStrength
        );
      }
    }
    const m = new THREE.MeshStandardMaterial({
      map: treeTextures.twigMap,
      normalMap: treeTextures.twigNormal,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.62,
      metalness: 0,
      emissive: new THREE.Color('#344214'),
      emissiveIntensity: emissiveStrength,
    });
    m.customProgramCacheKey = () => `foliage-v2-${emissiveStrength}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = wind.uWindTime;
      shader.uniforms.uWindField = wind.uWindField;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uWindTime;
          uniform sampler2D uWindField;
          `
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
            float windU = clamp((instPos.x / 40.0) * 0.5 + 0.5, 0.0, 1.0);
            float gust = texture2D(uWindField, vec2(windU, 0.5)).r;
            float tip = clamp(uv.y, 0.0, 1.0);
            float ph = instPos.x * 1.4 + instPos.y * 0.9 + instPos.z * 1.1;
            transformed.x += (gust * 0.14 + sin(uWindTime * 1.85 + ph) * 0.032) * tip;
            transformed.y += cos(uWindTime * 2.1 + ph) * 0.018 * tip;
          #endif
          `
        );
    };
    return m;
  };

  const treeLeafMat = useMemo(() => makeFoliageMat(0.22), [treeTextures, wind]);
  const hedgeLeafMat = useMemo(() => makeFoliageMat(0.12), [treeTextures, wind]);

  const branchGeos = useMemo(() => {
    const mk = (pts: THREE.Vector3[], r: number) =>
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 8, false);
    return [
      mk(
        [
          new THREE.Vector3(-2.3, -0.1, -3.1),
          new THREE.Vector3(-2.0, 1.0, -2.85),
          new THREE.Vector3(-1.35, 1.95, -2.25),
          new THREE.Vector3(-0.35, 2.55, -1.55),
        ],
        0.13
      ),
      mk(
        [
          new THREE.Vector3(-1.6, 1.7, -2.5),
          new THREE.Vector3(-1.05, 2.25, -1.8),
          new THREE.Vector3(-0.05, 2.65, -1.1),
        ],
        0.065
      ),
      mk(
        [
          new THREE.Vector3(-1.85, 1.5, -2.7),
          new THREE.Vector3(-2.45, 2.05, -2.2),
          new THREE.Vector3(-2.9, 2.35, -1.7),
        ],
        0.06
      ),
      mk(
        [
          new THREE.Vector3(-1.65, 1.7, -2.5),
          new THREE.Vector3(-1.2, 2.2, -3.2),
          new THREE.Vector3(-0.6, 2.5, -3.7),
        ],
        0.055
      ),
    ];
  }, []);

  const twigGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.66, 0.98, 1, 3);
    g.translate(0, 0.44, 0);
    return g;
  }, []);

  const TREE_CARDS = 105;
  const HEDGE_CARDS = 390;

  useEffect(() => {
    let seed = 5512;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    if (treeLeafRef.current) {
      const centers: Array<[number, number, number]> = [
        [-1.5, 2.05, -2.2],
        [-0.7, 2.45, -1.55],
        [0.05, 2.62, -1.15],
        [-2.25, 2.15, -2.0],
        [-2.75, 2.35, -1.65],
        [-1.15, 2.25, -3.15],
        [-0.55, 2.5, -3.55],
      ];
      for (let i = 0; i < TREE_CARDS; i++) {
        const c = centers[i % centers.length];
        dummy.position.set(
          c[0] + (rand() - 0.5) * 1.25,
          c[1] + (rand() - 0.45) * 0.72,
          c[2] + (rand() - 0.5) * 1.15
        );
        dummy.rotation.set(0.65 + (rand() - 0.5) * 0.9, rand() * Math.PI * 2, (rand() - 0.5) * 0.8);
        dummy.scale.setScalar(0.85 + rand() * 0.55);
        dummy.updateMatrix();
        treeLeafRef.current.setMatrixAt(i, dummy.matrix);

        const sunlit = dummy.position.x > -1.25 ? 1 : 0.68;
        col.setRGB(0.62 * sunlit + rand() * 0.25, 0.82 + rand() * 0.18, 0.34 + rand() * 0.12);
        treeLeafRef.current.setColorAt(i, col);
      }
      treeLeafRef.current.instanceMatrix.needsUpdate = true;
      if (treeLeafRef.current.instanceColor) treeLeafRef.current.instanceColor.needsUpdate = true;
    }

    if (hedgeLeafRef.current) {
      for (let i = 0; i < HEDGE_CARDS; i++) {
        let x = 0;
        let z = 0;
        if (i < 160) {
          // Back orchard hedgerow enclosing z = -7.6 .. -5.2 behind the stone wall
          x = -6.2 + rand() * 12.6;
          z = -8.4 + rand() * 2.2;
        } else if (i < 245) {
          // Left perimeter hedgerow (x = -6.8 .. -4.8, z = -7.8 .. 4.8)
          x = -6.8 + rand() * 1.8;
          z = -7.8 + rand() * 12.6;
        } else if (i < 330) {
          // Right perimeter hedgerow (x = 5.0 .. 7.2, z = -7.6 .. 4.8)
          x = 5.0 + rand() * 2.2;
          z = -7.6 + rand() * 12.4;
        } else {
          // Foreground-south framing hedge border behind default camera view
          x = -6.4 + rand() * 13.0;
          z = 4.2 + rand() * 2.0;
        }
        const hBase = getTerrainHeight(x, z);
        const y = hBase - 0.08 + rand() * 1.75;

        dummy.position.set(x, y, z);
        dummy.rotation.set(0.22 + (rand() - 0.5) * 0.9, rand() * Math.PI * 2, (rand() - 0.5) * 0.7);
        dummy.scale.setScalar(0.95 + rand() * 0.75);
        dummy.updateMatrix();
        hedgeLeafRef.current.setMatrixAt(i, dummy.matrix);

        const topLight = y > 1.2 ? 0.95 : 0.48;
        col.setRGB(0.28 * topLight + rand() * 0.16, 0.5 * topLight + rand() * 0.18, 0.2 + rand() * 0.08);
        hedgeLeafRef.current.setColorAt(i, col);
      }
      hedgeLeafRef.current.instanceMatrix.needsUpdate = true;
      if (hedgeLeafRef.current.instanceColor) hedgeLeafRef.current.instanceColor.needsUpdate = true;
    }
  }, []);

  useEffect(() => {
    return () => {
      branchGeos.forEach((g) => g.dispose());
      twigGeo.dispose();
      barkMat.dispose();
      treeLeafMat.dispose();
      hedgeLeafMat.dispose();
      Object.values(treeTextures).forEach((t) => t.dispose());
    };
  }, [branchGeos, twigGeo, barkMat, treeLeafMat, hedgeLeafMat, treeTextures]);

  const baseY = useMemo(() => getTerrainHeight(-2.3, -3.1) - 0.05, []);

  return (
    <group>
      <group position={[0, baseY, 0]}>
        {branchGeos.map((g, idx) => (
          <mesh key={idx} geometry={g} material={barkMat} castShadow receiveShadow />
        ))}
        <instancedMesh
          ref={treeLeafRef}
          args={[twigGeo, treeLeafMat, TREE_CARDS]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      </group>
      <instancedMesh
        ref={hedgeLeafRef}
        args={[twigGeo, hedgeLeafMat, HEDGE_CARDS]}
        receiveShadow
        frustumCulled={false}
      />
    </group>
  );
}

/**
 * Real Poly Haven plants, wildflowers, 3D grass tufts, painted wooden bench,
 * and interactive galvanized metal watering can.
 */
function PolyHavenModels({ onModelsReady }: { onModelsReady?: () => void }) {
  const shrub3 = useGLTF(MODEL_PATHS.shrub3);
  const fern = useGLTF(MODEL_PATHS.fern);
  const celandine = useGLTF(MODEL_PATHS.celandine);
  const sorrel = useGLTF(MODEL_PATHS.sorrel);
  const periwinkle = useGLTF(MODEL_PATHS.periwinkle);
  const bench = useGLTF(MODEL_PATHS.bench);
  const empodium = useGLTF(MODEL_PATHS.empodium);
  const bermuda = useGLTF(MODEL_PATHS.bermudaGrass);
  const meadow = useGLTF(MODEL_PATHS.meadowGrass);

  useEffect(() => {
    onModelsReady?.();
  }, [onModelsReady]);

  const staticInstances = useMemo(() => {
    const prep = (
      src: THREE.Object3D,
      x: number,
      z: number,
      scale: number,
      rotY: number,
      castShadow = false
    ) => {
      const c = src.clone(true);
      c.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = castShadow;
          o.receiveShadow = true;
        }
      });
      return {
        obj: c,
        pos: [x, getTerrainHeight(x, z) - 0.025, z] as [number, number, number],
        scale,
        rotY,
      };
    };

    return [
      // Painted wooden bench tucked beside the left-mid stone wall
      prep(bench.scene, -1.65, -4.15, 1.05, 0.32, true),
      // Shrubs & ferns along mossy stone wall base
      prep(shrub3.scene, -0.4, -4.55, 2.3, 0.4),
      prep(shrub3.scene, 1.35, -4.55, 2.1, 2.3),
      prep(shrub3.scene, -2.85, -4.35, 2.5, 1.2),
      prep(fern.scene, -1.75, -2.3, 1.35, 0.5, true),
      prep(fern.scene, -0.75, -3.55, 1.3, 2.2),
      prep(fern.scene, 2.25, -2.35, 1.35, 4.1),
      // Real 3D Poly Haven flowering ground cover & hero grass tufts
      prep(periwinkle.scene, 1.9, -2.3, 1.55, 2.1),
      prep(periwinkle.scene, -0.65, -2.1, 1.65, 0.5),
      prep(celandine.scene, -0.25, -0.8, 2.1, 1.0),
      // Right gravel path shrubs, outer orchard ferns & perimeter greenery for 360-degree roam
      prep(shrub3.scene, -4.6, -1.8, 2.4, 1.4, true),
      prep(shrub3.scene, -4.2, -7.2, 2.7, 0.7, true),
      prep(shrub3.scene, -0.6, -7.8, 2.5, 2.6, true),
      prep(shrub3.scene, 3.6, -1.2, 2.2, 1.8),
      prep(shrub3.scene, 5.4, -3.4, 2.6, 0.4),
      prep(fern.scene, -3.4, -5.8, 1.5, 1.1),
      prep(fern.scene, -2.5, 0.9, 1.35, 1.7),
      prep(celandine.scene, 1.6, 0.2, 2.0, 2.8),
      prep(sorrel.scene, -1.2, -1.1, 5.2, 1.2),
      prep(sorrel.scene, 2.05, -0.35, 4.8, 3.1),
      prep(empodium.scene, 0.12, 0.55, 1.3, 0.9),
      prep(empodium.scene, 1.55, 0.72, 1.2, 2.4),
      prep(bermuda.scene, 0.25, 0.2, 2.1, 0.5),
      prep(bermuda.scene, 1.35, 0.1, 2.2, 2.1),
      prep(meadow.scene, 0.05, -0.45, 1.45, 1.2),
      prep(meadow.scene, 1.45, -0.65, 1.55, 3.3),
    ];
  }, [
    bench.scene,
    shrub3.scene,
    fern.scene,
    periwinkle.scene,
    celandine.scene,
    sorrel.scene,
    empodium.scene,
    bermuda.scene,
    meadow.scene,
  ]);

  const modelBatch = useMemo(() => {
    const batches = new Map<string, { mesh: THREE.Mesh; matrices: THREE.Matrix4[] }>();
    const placement = new THREE.Object3D();
    for (const item of staticInstances) {
      placement.position.set(...item.pos);
      placement.rotation.set(0, item.rotY, 0);
      placement.scale.setScalar(item.scale);
      placement.updateMatrix();
      item.obj.updateMatrixWorld(true);
      item.obj.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const key = `${object.geometry.uuid}:${materials.map((m) => m.uuid).join(',')}:${object.castShadow}`;
        let batch = batches.get(key);
        if (!batch) {
          batch = { mesh: object, matrices: [] };
          batches.set(key, batch);
        }
        batch.matrices.push(new THREE.Matrix4().multiplyMatrices(placement.matrix, object.matrixWorld));
      });
    }
    const group = new THREE.Group();
    for (const { mesh, matrices } of batches.values()) {
      const instance = new THREE.InstancedMesh(mesh.geometry, mesh.material, matrices.length);
      matrices.forEach((matrix, index) => instance.setMatrixAt(index, matrix));
      instance.castShadow = mesh.castShadow;
      instance.receiveShadow = true;
      instance.computeBoundingSphere();
      group.add(instance);
    }
    return group;
  }, [staticInstances]);

  useEffect(() => () => {
    modelBatch.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
  }, [modelBatch]);

  return <primitive object={modelBatch} dispose={null} />;
}

/** Mossy dry-stone boundary wall with an open garden archway leading to the outer meadow */
export function StoneWall() {
  const stoneMat = usePbrMaterial('/assets/textures/mossy_stone_wall', [3.2, 1], 0.92, 1.25, true);
  const ivyRef = useRef<THREE.InstancedMesh>(null!);

  // Leave a clean garden walkway archway around x = -1.85 for 360-degree roaming
  const segments = useMemo(
    () => [
      // Leave a clean garden walkway archway around x = -1.85; side stone walls enclose perimeter tightly
      { x: -4.2, z: -5.1, y: getTerrainHeight(-4.2, -5.1) + 0.5, rotY: -0.04, width: 2.8 },
      { x: 0.05, z: -5.08, y: getTerrainHeight(0.05, -5.08) + 0.5, rotY: 0.02, width: 2.2 },
      { x: 2.25, z: -5.05, y: getTerrainHeight(2.25, -5.05) + 0.5, rotY: 0.04, width: 2.2 },
      { x: -5.45, z: -1.6, y: getTerrainHeight(-5.45, -1.6) + 0.48, rotY: 1.48, width: 6.8 },
      { x: 5.55, z: -1.4, y: getTerrainHeight(5.55, -1.4) + 0.48, rotY: -1.48, width: 6.8 },
      { x: -0.2, z: -7.55, y: getTerrainHeight(-0.2, -7.55) + 0.48, rotY: 0.01, width: 10.8 },
      { x: 0.1, z: 4.55, y: getTerrainHeight(0.1, 4.55) + 0.42, rotY: 0.01, width: 11.2 },
    ],
    []
  );

  const ivyGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.055, 0.01, 0.06, 0.07, 0, 0.11);
    s.bezierCurveTo(-0.06, 0.07, -0.055, 0.01, 0, 0);
    return new THREE.ShapeGeometry(s, 6);
  }, []);

  const ivyMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2c4c1c',
        roughness: 0.42,
        side: THREE.DoubleSide,
      }),
    []
  );

  const IVY_COUNT = 120;
  useEffect(() => {
    const mesh = ivyRef.current;
    if (!mesh) return;
    let seed = 8841;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < IVY_COUNT; i++) {
      const onCottage = i > 85;
      if (onCottage) {
        dummy.position.set(2.85 + rand() * 1.4, 0.4 + rand() * 2.2, -4.3 + rand() * 0.25);
        dummy.rotation.set((rand() - 0.5) * 0.6, (rand() - 0.5) * 0.5, (rand() - 0.5) * 1.8);
      } else {
        const x = -4.2 + rand() * 6.8;
        const baseY = getTerrainHeight(x, -4.85);
        dummy.position.set(x, baseY + 0.18 + rand() * 0.92, -4.84 + rand() * 0.12);
        dummy.rotation.set(0.2 + (rand() - 0.5) * 0.7, (rand() - 0.5) * 0.6, (rand() - 0.5) * 2.1);
      }
      dummy.scale.setScalar(0.75 + rand() * 0.85);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      col.setRGB(0.16 + rand() * 0.14, 0.34 + rand() * 0.18, 0.1 + rand() * 0.08);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, []);

  useEffect(() => {
    return () => {
      ivyGeo.dispose();
      ivyMat.dispose();
    };
  }, [ivyGeo, ivyMat]);

  return (
    <group>
      {segments.map((seg, i) => (
        <group key={i} position={[seg.x, seg.y, seg.z]} rotation={[0, seg.rotY, 0]}>
          <mesh material={stoneMat} castShadow receiveShadow>
            <boxGeometry args={[seg.width, 1.06, 0.46]} />
          </mesh>
          <mesh material={stoneMat} position={[0, 0.55, 0]} castShadow receiveShadow>
            <boxGeometry args={[seg.width + 0.06, 0.12, 0.54]} />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={ivyRef} args={[ivyGeo, ivyMat, IVY_COUNT]} receiveShadow />
    </group>
  );
}

/** Complete 4-sided stone cottage architecture with gable roof, chimney, door & glowing sash windows */
export function CottageCorner({
  lightStateRef,
}: {
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
}) {
  const stoneMat = usePbrMaterial('/assets/textures/rustic_stone_wall', [2.2, 2.5], 0.9, 1.15, false);
  const roofMat = usePbrMaterial('/assets/textures/roof_tiles_14', [2.6, 2], 0.85, 1.0, false);
  const baseY = useMemo(() => getTerrainHeight(4.5, -5.8) - 0.1, []);
  const glassMatRef = useRef<THREE.MeshPhysicalMaterial>(null!);
  const sideGlassMatRef = useRef<THREE.MeshPhysicalMaterial>(null!);
  const windowLightRef = useRef<THREE.PointLight>(null!);

  useFrame(() => {
    const glow = lightStateRef.current.windowGlow;
    if (glassMatRef.current) {
      glassMatRef.current.emissiveIntensity = glow * 1.45;
    }
    if (sideGlassMatRef.current) {
      sideGlassMatRef.current.emissiveIntensity = glow * 1.45;
    }
    if (windowLightRef.current) {
      windowLightRef.current.intensity = glow * 2.6;
    }
  });

  return (
    <group position={[4.5, baseY, -5.8]} rotation={[0, -0.32, 0]}>
      {/* Main stone cottage body */}
      <mesh material={stoneMat} position={[0, 1.9, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.2, 3.8, 3.6]} />
      </mesh>
      {/* Front & back pitched tiled gable roof slopes */}
      <mesh material={roofMat} position={[0, 4.2, 0.85]} rotation={[0.48, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.6, 0.22, 2.45]} />
      </mesh>
      <mesh material={roofMat} position={[0, 4.2, -0.85]} rotation={[-0.48, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.6, 0.22, 2.45]} />
      </mesh>
      {/* Stone chimney */}
      <mesh material={stoneMat} position={[1.45, 4.85, -0.25]} castShadow receiveShadow>
        <boxGeometry args={[0.58, 1.5, 0.58]} />
      </mesh>
      {/* Oak cottage door overlooking gravel path */}
      <group position={[-2.11, 1.05, 0.35]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.92, 1.96, 0.08]} />
          <meshStandardMaterial color="#4e3722" roughness={0.82} />
        </mesh>
        <mesh position={[0.32, -0.05, 0.05]}>
          <sphereGeometry args={[0.032, 8, 6]} />
          <meshStandardMaterial color="#d2ab58" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, -0.96, 0.28]} receiveShadow>
          <boxGeometry args={[1.18, 0.14, 0.52]} />
          <meshStandardMaterial color="#8d8374" roughness={0.85} />
        </mesh>
      </group>
      {/* Back window so roaming 360° behind cottage looks finished */}
      <mesh position={[0, 2.1, -1.81]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[0.88, 1.15]} />
        <meshPhysicalMaterial
          ref={sideGlassMatRef}
          color="#152026"
          emissive="#f4b35e"
          emissiveIntensity={0}
          roughness={0.08}
          metalness={0.2}
        />
      </mesh>

      <group position={[-0.45, 2.0, 1.81]}>
        <pointLight
          ref={windowLightRef}
          position={[0, 0, 0.45]}
          color="#ffbe72"
          intensity={0}
          distance={6.5}
          decay={2}
        />
        <mesh position={[0, 0, 0.01]}>
          <planeGeometry args={[0.92, 1.24]} />
          <meshPhysicalMaterial
            ref={glassMatRef}
            color="#152026"
            emissive="#f4b35e"
            emissiveIntensity={0}
            roughness={0.08}
            metalness={0.2}
            reflectivity={0.95}
          />
        </mesh>
        <mesh position={[0, 0.64, 0.03]} castShadow>
          <boxGeometry args={[1.08, 0.08, 0.07]} />
          <meshStandardMaterial color="#dcd6c8" roughness={0.6} />
        </mesh>
        <mesh position={[0, -0.64, 0.03]} castShadow>
          <boxGeometry args={[1.14, 0.1, 0.11]} />
          <meshStandardMaterial color="#b9b09f" roughness={0.75} />
        </mesh>
        <mesh position={[-0.5, 0, 0.03]} castShadow>
          <boxGeometry args={[0.08, 1.24, 0.07]} />
          <meshStandardMaterial color="#dcd6c8" roughness={0.6} />
        </mesh>
        <mesh position={[0.5, 0, 0.03]} castShadow>
          <boxGeometry args={[0.08, 1.24, 0.07]} />
          <meshStandardMaterial color="#dcd6c8" roughness={0.6} />
        </mesh>
        {[-0.16, 0.16].map((mx, i) => (
          <mesh key={`v-${i}`} position={[mx, 0, 0.03]}>
            <boxGeometry args={[0.03, 1.24, 0.04]} />
            <meshStandardMaterial color="#dcd6c8" roughness={0.6} />
          </mesh>
        ))}
        {[-0.25, 0.05, 0.35].map((my, i) => (
          <mesh key={`h-${i}`} position={[0, my, 0.03]}>
            <boxGeometry args={[0.92, 0.03, 0.04]} />
            <meshStandardMaterial color="#dcd6c8" roughness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Instanced delicate cottage border blossoms & purple lavender spikes along the wall & cottage */
export function CottageFlowers() {
  const flowerHeadRef = useRef<THREE.InstancedMesh>(null!);
  const stemRef = useRef<THREE.InstancedMesh>(null!);

  const blossomGeo = useMemo(() => new THREE.SphereGeometry(0.022, 6, 5), []);
  const spikeGeo = useMemo(() => new THREE.CapsuleGeometry(0.018, 0.16, 4, 6), []);
  const blossomMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 }),
    []
  );
  const stemMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#395526', roughness: 0.86 }),
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let bIdx = 0;
    let sIdx = 0;

    // Botanical hydrangea umbels made of dozens of tiny individual florets
    const hydCenters: Array<[number, number, number]> = [
      [2.52, -2.85, 0.34],
      [2.85, -3.15, 0.46],
      [2.38, -3.3, 0.28],
      [3.12, -3.45, 0.4],
    ];
    if (flowerHeadRef.current) {
      for (let h = 0; h < hydCenters.length; h++) {
        const [cx, cz, hOff] = hydCenters[h];
        const cy = getTerrainHeight(cx, cz) + hOff;
        for (let k = 0; k < 22; k++) {
          const phi = Math.acos(1 - (2 * (k + 0.5)) / 22);
          const theta = Math.PI * (1 + Math.sqrt(5)) * k;
          const rad = 0.08 + (k % 3) * 0.022;
          dummy.position.set(
            cx + Math.sin(phi) * Math.cos(theta) * rad,
            cy + Math.cos(phi) * rad * 0.85,
            cz + Math.sin(phi) * Math.sin(theta) * rad
          );
          dummy.scale.set(1.15, 0.75, 1.15);
          dummy.rotation.set(k * 0.4, theta, 0);
          dummy.updateMatrix();
          flowerHeadRef.current.setMatrixAt(bIdx, dummy.matrix);
          col.setRGB(0.84 + (k % 4) * 0.03, 0.55 + (k % 3) * 0.04, 0.69 + (k % 5) * 0.025);
          flowerHeadRef.current.setColorAt(bIdx, col);
          bIdx++;
        }
      }
      flowerHeadRef.current.count = bIdx;
      flowerHeadRef.current.instanceMatrix.needsUpdate = true;
      if (flowerHeadRef.current.instanceColor) flowerHeadRef.current.instanceColor.needsUpdate = true;
    }

    // Lavender spikes
    const lavSpots: Array<[number, number]> = [
      [1.4, -3.5],
      [1.85, -3.15],
      [2.25, -3.65],
      [-0.45, -3.85],
      [-0.95, -3.65],
    ];
    if (stemRef.current) {
      for (const [lx, lz] of lavSpots) {
        const ly = getTerrainHeight(lx, lz);
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          dummy.position.set(
            lx + Math.cos(a) * 0.09,
            ly + 0.18 + (k % 2) * 0.05,
            lz + Math.sin(a) * 0.09
          );
          dummy.rotation.set(Math.sin(a) * 0.14, 0, Math.cos(a) * 0.14);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          stemRef.current.setMatrixAt(sIdx, dummy.matrix);
          col.setRGB(0.46 + (k % 3) * 0.04, 0.39 + (k % 2) * 0.04, 0.68 + (k % 3) * 0.03);
          stemRef.current.setColorAt(sIdx, col);
          sIdx++;
        }
      }
      stemRef.current.count = sIdx;
      stemRef.current.instanceMatrix.needsUpdate = true;
      if (stemRef.current.instanceColor) stemRef.current.instanceColor.needsUpdate = true;
    }

    return () => {
      blossomGeo.dispose();
      spikeGeo.dispose();
      blossomMat.dispose();
      stemMat.dispose();
    };
  }, [blossomGeo, spikeGeo, blossomMat, stemMat]);

  return (
    <group>
      <instancedMesh ref={flowerHeadRef} args={[blossomGeo, blossomMat, 96]} receiveShadow />
      <instancedMesh ref={stemRef} args={[spikeGeo, stemMat, 40]} receiveShadow />
    </group>
  );
}

export function GardenEnvironment({
  wind,
  lightStateRef,
  onModelsReady,
}: {
  wind: WindSystem;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  onModelsReady?: () => void;
}) {
  return (
    <>
      <StoneWall />
      <CottageCorner lightStateRef={lightStateRef} />
      <CottageFlowers />
      <TreeAndHedgeBackdrop wind={wind} />
      <Suspense fallback={null}>
        <PolyHavenModels onModelsReady={onModelsReady} />
      </Suspense>
    </>
  );
}
