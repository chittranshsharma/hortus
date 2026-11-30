import * as THREE from 'three';
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  length,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import type { WindSystem } from '../WindSystem';

export function createTslGrassMaterial(
  colorHex: string,
  tex: THREE.Texture,
  wind: WindSystem,
  uNightFactor: { value: number },
  backlitBoost: number
): THREE.MeshStandardMaterial {
  const mat = new MeshStandardNodeMaterial({
    color: new THREE.Color(colorHex),
    map: tex,
    alphaTest: 0.28,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const uTime = uniform(wind.uWindTime.value);
  const uNight = uniform(uNightFactor.value);
  const uRing0 = uniform(wind.uWindRings.value[0].clone());

  const localPos = positionLocal;
  const worldXZ = positionWorld.xz;
  const bladeH = clamp(uv().y, 0.0, 1.0);
  const flex = pow(bladeH, 1.85);

  const camDist = length(cameraPosition.xz.sub(worldXZ));
  const distFade = float(1.0).sub(smoothstep(14.5, 24.0, camDist));

  const windU = clamp(worldXZ.x.div(40.0).mul(0.5).add(0.5), 0.0, 1.0);
  const gust = texture(wind.uWindField.value, vec2(windU, 0.5)).r;
  const phase = worldXZ.x.mul(0.78).add(worldXZ.y.mul(1.19));

  const d0 = worldXZ.sub(uRing0.xy);
  const len0 = length(d0);
  const band0 = exp(pow(len0.sub(uRing0.z.mul(3.2)).mul(1.8), 2.0).negate())
    .mul(clamp(float(1.0).sub(uRing0.z.div(2.4)), 0.0, 1.0))
    .mul(uRing0.w);

  const swayX = gust
    .mul(0.34)
    .add(sin(uTime.mul(1.7).add(phase)).mul(0.06))
    .add(sin(uTime.mul(3.1).add(phase.mul(1.7))).mul(0.024))
    .add(d0.x.div(len0.add(0.02)).mul(band0).mul(0.45));
  const swayZ = cos(uTime.mul(1.45).add(phase.mul(0.9)))
    .mul(0.032)
    .add(d0.y.div(len0.add(0.02)).mul(band0).mul(0.45));

  mat.positionNode = vec3(
    localPos.x.add(swayX.mul(flex)),
    localPos.y.mul(mix(0.25, 1.0, distFade)),
    localPos.z.add(swayZ.mul(flex))
  );

  const rootAO = mix(0.48, 1.1, pow(bladeH, 0.8));
  const baseTex = texture(tex, uv());
  mat.colorNode = vec3(mat.color.r, mat.color.g, mat.color.b)
    .mul(baseTex.rgb)
    .mul(rootAO)
    .mul(mix(0.2, 1.0, distFade));

  const tipGlow = pow(bladeH, 1.9).mul(backlitBoost).mul(float(1.0).sub(uNight));
  mat.emissiveNode = vec3(0.42, 0.44, 0.14).mul(tipGlow);

  mat.onBeforeRender = () => {
    uTime.value = wind.uWindTime.value;
    uNight.value = uNightFactor.value;
    uRing0.value.copy(wind.uWindRings.value[0]);
  };

  return mat as unknown as THREE.MeshStandardMaterial;
}

export function createTslTerrainMaterial(
  grassDiff: THREE.Texture,
  grassNorm: THREE.Texture,
  grassRough: THREE.Texture,
  soilDiff: THREE.Texture,
  soilRough: THREE.Texture,
  gravelDiff: THREE.Texture,
  wetnessUniform: { value: number },
  plantHighlightUniform: { value: number }
): THREE.MeshStandardMaterial {
  const mat = new MeshStandardNodeMaterial({
    map: grassDiff,
    normalMap: grassNorm,
    roughnessMap: grassRough,
    roughness: 0.96,
    metalness: 0.0,
    vertexColors: true,
  });

  const uWet = uniform(wetnessUniform.value);
  const uHighlight = uniform(plantHighlightUniform.value);

  const baseUv = uv();
  const grassCol = texture(grassDiff, baseUv).rgb;
  const soilCol = texture(soilDiff, baseUv.mul(1.45)).rgb;
  const gravelCol = texture(gravelDiff, baseUv.mul(1.3)).rgb;
  const vCol = vertexColor().rgb;

  const wSoil = clamp(vCol.r, 0.0, 1.0);
  const wPath = clamp(vCol.g, 0.0, 1.0);
  const wMoss = clamp(vCol.b, 0.0, 1.0);

  const darkLoamBase = soilCol.mul(vec3(0.68, 0.6, 0.54));
  const stemWet = smoothstep(0.55, 0.95, wSoil)
    .mul(0.25)
    .add(uWet.mul(wSoil.mul(0.28).add(0.14)));
  const darkLoam = darkLoamBase.mul(float(1.0).sub(clamp(stemWet, 0.0, 0.45)));

  const grassTinted = grassCol.mul(vec3(0.84, 0.92, 0.72));
  const soilMixed = mix(grassTinted, darkLoam, wSoil);
  const pathMixed = mix(soilMixed, gravelCol.mul(float(1.0).sub(uWet.mul(0.2))), wPath);
  const mossMixed = mix(
    pathMixed,
    pathMixed.mul(vec3(0.76, 0.88, 0.62)),
    wMoss.mul(0.48).mul(float(1.0).sub(wPath))
  );

  const validSoil = smoothstep(0.16, 0.45, wSoil).mul(
    float(1.0).sub(smoothstep(0.18, 0.35, wPath))
  );
  mat.colorNode = mossMixed.add(vec3(0.18, 0.32, 0.1).mul(validSoil).mul(uHighlight));

  const rGrass = texture(grassRough, baseUv).g;
  const rSoil = texture(soilRough, baseUv.mul(1.45)).g;
  const rComb = mix(rGrass, rSoil, wSoil);
  mat.roughnessNode = mix(
    rComb,
    rComb.mul(0.55),
    clamp(uWet.mul(wSoil.mul(0.6).add(0.25)), 0.0, 0.65)
  );

  mat.onBeforeRender = () => {
    uWet.value = wetnessUniform.value;
    uHighlight.value = plantHighlightUniform.value;
  };

  return mat as unknown as THREE.MeshStandardMaterial;
}

export function createTslPetalMaterial(
  isInner: boolean,
  albedo: THREE.Texture,
  normal: THREE.Texture,
  roughness: THREE.Texture,
  timeUniform: { value: number },
  uNightFactor: { value: number },
  uHumGlow: { value: number }
): THREE.MeshPhysicalMaterial {
  const mat = new MeshPhysicalNodeMaterial({
    map: albedo,
    normalMap: normal,
    normalScale: new THREE.Vector2(isInner ? 0.65 : 0.55, isInner ? 0.65 : 0.55),
    roughnessMap: roughness,
    color: new THREE.Color(isInner ? '#ffffff' : '#fffdf8'),
    roughness: isInner ? 0.3 : 0.35,
    metalness: 0,
    sheen: isInner ? 0.58 : 0.45,
    sheenColor: new THREE.Color('#fff7df'),
    side: THREE.DoubleSide,
  });

  const uTime = uniform(timeUniform.value);
  const uNight = uniform(uNightFactor.value);
  const uHum = uniform(uHumGlow.value);

  const p = positionLocal;
  const tipFlutter = pow(clamp(float(1.0).sub(uv().y), 0.0, 1.0), 2.2);
  const flutterZ = sin(uTime.mul(3.1).add(p.x.mul(18.0)).add(p.y.mul(9.0)))
    .mul(0.005)
    .mul(tipFlutter);
  mat.positionNode = vec3(p.x, p.y, p.z.add(flutterZ));

  const rim = pow(float(1.0).sub(abs(dot(normalView, positionViewDirection))), 1.75);
  const dayGlow = vec3(0.26, 0.23, 0.13).mul(rim.mul(0.85).add(0.15));
  const moonGlow = vec3(0.22, 0.27, 0.36).mul(rim.mul(1.15).add(0.24));
  const humBoost = vec3(0.32, 0.28, 0.16).mul(rim.mul(1.25).add(0.16)).mul(uHum);

  mat.emissiveNode = mix(dayGlow, moonGlow, clamp(uNight, 0.0, 1.0)).add(humBoost);

  mat.onBeforeRender = () => {
    uTime.value = timeUniform.value;
    uNight.value = uNightFactor.value;
    uHum.value = uHumGlow.value;
  };

  return mat as unknown as THREE.MeshPhysicalMaterial;
}

export function createTslFoliageMaterial(
  twigMap: THREE.Texture,
  twigNormal: THREE.Texture,
  wind: WindSystem,
  emissiveStrength = 0.2
): THREE.MeshStandardMaterial {
  const mat = new MeshStandardNodeMaterial({
    map: twigMap,
    normalMap: twigNormal,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0,
    emissive: new THREE.Color('#344214'),
    emissiveIntensity: emissiveStrength,
  });

  const uTime = uniform(wind.uWindTime.value);
  const p = positionLocal;
  const wp = positionWorld;
  const tip = clamp(uv().y, 0.0, 1.0);
  const ph = wp.x.mul(1.4).add(wp.y.mul(0.9)).add(wp.z.mul(1.1));
  const swX = sin(uTime.mul(1.85).add(ph)).mul(0.032).mul(tip);
  const swY = cos(uTime.mul(2.1).add(ph)).mul(0.018).mul(tip);
  mat.positionNode = vec3(p.x.add(swX), p.y.add(swY), p.z);

  mat.onBeforeRender = () => {
    uTime.value = wind.uWindTime.value;
  };

  return mat as unknown as THREE.MeshStandardMaterial;
}

export function createTslCatFurMaterial(
  colorHex: string,
  map?: THREE.Texture,
  normalMap?: THREE.Texture,
  roughness = 0.86
): THREE.MeshStandardMaterial {
  const mat = new MeshStandardNodeMaterial({
    color: new THREE.Color(colorHex),
    map,
    normalMap,
    normalScale: normalMap ? new THREE.Vector2(0.5, 0.5) : undefined,
    roughness,
    metalness: 0.0,
  });

  const rim = pow(float(1.0).sub(abs(dot(normalView, positionViewDirection))), 2.2);
  mat.emissiveNode = vec3(0.45, 0.34, 0.22).mul(rim.mul(0.28));
  return mat as unknown as THREE.MeshStandardMaterial;
}
