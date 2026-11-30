import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import type { WindSystem } from './WindSystem';
import { getTerrainHeight } from './terrainHeight';
import type { InterpolatedLightState } from './types';

const MODEL_PATHS = {
  shrub3: '/assets/models/shrub_03/shrub_03_1k.gltf',
  fern: '/assets/models/fern_02/fern_02_1k.gltf',
  celandine: '/assets/models/celandine_01/celandine_01_1k.gltf',
  sorrel: '/assets/models/shrub_sorrel_01/shrub_sorrel_01_1k.gltf',
  periwinkle: '/assets/models/periwinkle_plant/periwinkle_plant_1k.gltf',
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
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy());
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
  }, [basePath, gl, hasAo, normalScale, repeat, roughness]);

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
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy());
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
  const HEDGE_CARDS = 300;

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
        const rightWing = i > 235;
        const x = rightWing ? 4.8 + rand() * 6.5 : -6.8 + rand() * 10.2;
        const z = rightWing ? -5.8 + rand() * 5.2 : -5.35 - rand() * 3.8;
        const hBase = getTerrainHeight(x, z);
        const y = hBase + 0.05 + rand() * 1.55 + (z < -7.0 ? 0.35 : 0);

        dummy.position.set(x, y, z);
        dummy.rotation.set(0.22 + (rand() - 0.5) * 0.9, rand() * Math.PI * 2, (rand() - 0.5) * 0.7);
        dummy.scale.setScalar(0.85 + rand() * 0.65);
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
function PolyHavenModels({ onWaterGarden }: { onWaterGarden: () => void }) {
  const shrub3 = useGLTF(MODEL_PATHS.shrub3);
  const fern = useGLTF(MODEL_PATHS.fern);
  const celandine = useGLTF(MODEL_PATHS.celandine);
  const sorrel = useGLTF(MODEL_PATHS.sorrel);
  const periwinkle = useGLTF(MODEL_PATHS.periwinkle);
  const bench = useGLTF(MODEL_PATHS.bench);
  const wateringCan = useGLTF(MODEL_PATHS.wateringCan);
  const empodium = useGLTF(MODEL_PATHS.empodium);
  const bermuda = useGLTF(MODEL_PATHS.bermudaGrass);
  const meadow = useGLTF(MODEL_PATHS.meadowGrass);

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

  const canClone = useMemo(() => {
    const c = wateringCan.scene.clone(true);
    c.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return c;
  }, [wateringCan.scene]);

  const canY = useMemo(() => getTerrainHeight(2.1, 0.65) - 0.015, []);

  return (
    <>
      {staticInstances.map((item, idx) => (
        <primitive
          key={idx}
          object={item.obj}
          position={item.pos}
          rotation={[0, item.rotY, 0]}
          scale={item.scale}
        />
      ))}

      {/* Interactive galvanized watering can beside the garden bed */}
      <primitive
        object={canClone}
        position={[2.1, canY, 0.65]}
        rotation={[0, -2.3, 0]}
        scale={1.35}
        onClick={(e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          onWaterGarden();
        }}
        onPointerEnter={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerLeave={() => {
          document.body.style.cursor = '';
        }}
      />
    </>
  );
}

/** Mossy dry-stone boundary wall using Poly Haven mossy_stone_wall PBR + climbing ivy leaves */
export function StoneWall() {
  const stoneMat = usePbrMaterial('/assets/textures/mossy_stone_wall', [3.2, 1], 0.92, 1.25, true);
  const ivyRef = useRef<THREE.InstancedMesh>(null!);

  const segments = useMemo(
    () =>
      [-4.2, -1.8, 0.6, 2.9].map((x, idx) => ({
        x,
        z: -5.1 - Math.sin(idx * 0.6) * 0.1,
        y: getTerrainHeight(x, -5.1) + 0.5,
        rotY: (idx - 1.5) * 0.025,
      })),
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
            <boxGeometry args={[2.46, 1.06, 0.46]} />
          </mesh>
          <mesh material={stoneMat} position={[0, 0.55, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.5, 0.12, 0.54]} />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={ivyRef} args={[ivyGeo, ivyMat, IVY_COUNT]} receiveShadow />
    </group>
  );
}

/** Cottage corner with rustic stone, tiled roof, sash window & warm evening window glow */
export function CottageCorner({
  lightStateRef,
}: {
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
}) {
  const stoneMat = usePbrMaterial('/assets/textures/rustic_stone_wall', [2, 2.5], 0.9, 1.15, false);
  const roofMat = usePbrMaterial('/assets/textures/roof_tiles_14', [2.5, 2], 0.85, 1.0, false);
  const baseY = useMemo(() => getTerrainHeight(4.5, -5.8) - 0.1, []);
  const glassMatRef = useRef<THREE.MeshPhysicalMaterial>(null!);
  const windowLightRef = useRef<THREE.PointLight>(null!);

  useFrame(() => {
    const glow = lightStateRef.current.windowGlow;
    if (glassMatRef.current) {
      glassMatRef.current.emissiveIntensity = glow * 1.45;
    }
    if (windowLightRef.current) {
      windowLightRef.current.intensity = glow * 2.6;
    }
  });

  return (
    <group position={[4.5, baseY, -5.8]} rotation={[0, -0.32, 0]}>
      <mesh material={stoneMat} position={[0, 1.9, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.8, 3.8, 2.8]} />
      </mesh>
      <mesh material={roofMat} position={[0, 4.15, 0.1]} rotation={[0.42, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.2, 0.24, 3.4]} />
      </mesh>

      <group position={[-0.45, 2.0, 1.41]}>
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

/** Hydrangea clusters & purple lavender spires near the cottage and wall */
export function CottageFlowers() {
  const lavenderSpots: Array<[number, number]> = [
    [1.4, -3.5],
    [1.85, -3.15],
    [2.25, -3.65],
    [-0.45, -3.85],
    [-1.05, -3.65],
  ];

  const hydrangeaSpots: Array<[number, number, number]> = [
    [2.52, -2.75, 0.56],
    [2.85, -3.05, 0.72],
    [2.42, -3.25, 0.48],
    [3.12, -3.45, 0.62],
  ];

  return (
    <group>
      {lavenderSpots.map(([x, z], i) => {
        const y = getTerrainHeight(x, z);
        return (
          <group key={`lav-${i}`} position={[x, y, z]}>
            {[0, 1, 2, 3, 4, 5, 6].map((k) => {
              const a = (k / 7) * Math.PI * 2;
              return (
                <mesh
                  key={k}
                  position={[Math.cos(a) * 0.09, 0.25 + (k % 2) * 0.07, Math.sin(a) * 0.09]}
                  rotation={[Math.sin(a) * 0.14, 0, Math.cos(a) * 0.14]}
                >
                  <capsuleGeometry args={[0.025, 0.2, 4, 6]} />
                  <meshStandardMaterial color="#7d69ae" roughness={0.82} />
                </mesh>
              );
            })}
          </group>
        );
      })}

      {hydrangeaSpots.map(([x, z, hOff], i) => {
        const y = getTerrainHeight(x, z) + hOff;
        return (
          <group key={`hyd-${i}`} position={[x, y, z]}>
            <mesh receiveShadow>
              <dodecahedronGeometry args={[0.17, 1]} />
              <meshStandardMaterial color="#d989ab" roughness={0.75} />
            </mesh>
            <mesh position={[0.1, -0.05, 0.07]}>
              <dodecahedronGeometry args={[0.12, 1]} />
              <meshStandardMaterial color="#c9779b" roughness={0.75} />
            </mesh>
            <mesh position={[-0.08, -0.1, 0.04]}>
              <dodecahedronGeometry args={[0.15, 1]} />
              <meshStandardMaterial color="#345622" roughness={0.85} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

export function GardenEnvironment({
  wind,
  lightStateRef,
  onWaterGarden,
}: {
  wind: WindSystem;
  lightStateRef: React.MutableRefObject<InterpolatedLightState>;
  onWaterGarden: () => void;
}) {
  return (
    <>
      <StoneWall />
      <CottageCorner lightStateRef={lightStateRef} />
      <CottageFlowers />
      <TreeAndHedgeBackdrop wind={wind} />
      <Suspense fallback={null}>
        <PolyHavenModels onWaterGarden={onWaterGarden} />
      </Suspense>
    </>
  );
}
