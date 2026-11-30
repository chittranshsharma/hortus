import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';

const LazyArSessionController = React.lazy(() => import('../features/ar/ArSessionController'));

import type { TimePresetId } from '../config';
import { AdaptiveQualityController, detectQualityTier } from './QualityManager';
import { WindSystem } from './WindSystem';
import { SkyAndLighting } from './SkyAndLighting';
import { Terrain } from './Terrain';
import { Grass } from './Grass';
import { LilyGardenBed, LILY_PLACEMENTS } from './Lilies';
import { GardenEnvironment } from './Environment';
import { GardenCat } from './GardenCat';
import { CatToys, createInitialToyState } from './CatToys';
import {
  createKnockedPropsShared,
  KnockableProps,
} from './KnockableProps';
import {
  MAX_PLANTED_POOL,
  PlantedLilies,
} from './PlantedLilies';
import {
  Lanterns,
  type LitLanternTarget,
} from './Lanterns';
import { MAX_LANTERN_POOL } from './gardenLayout';
import type { SavedLantern, SavedPlantedLily } from '../utils/storage';
import {
  Bee,
  Butterfly,
  CanopyDrifters,
  Dragonfly,
  Fireflies,
  Ladybug,
  PollenMotes,
  WallBird,
  WallSnail,
} from './Creatures';
import { WeatherAndWater } from './WeatherAndWater';
import { CameraController, WindInteraction } from './Interactions';
import { HandRing } from './HandRing';
import { PostProcessing } from './PostProcessing';
import {
  CinematicIntro,
  createInitialIntroPose,
} from './CinematicIntro';
import { getTerrainHeight } from './terrainHeight';
import {
  createSharedInputChannel,
  type SharedInputChannel,
} from './InputIntents';
import {
  createGardenRenderer,
  getActiveRendererBackend,
  isWebGpuRenderer,
} from './renderer/RendererFactory';
import type {
  DevStats,
  InterpolatedLightState,
  PointerTelemetry,
  QualityTier,
  RendererBackend,
  ToolMode,
  ToyMode,
} from './types';

function SceneInner({
  wind,
  preset,
  toolMode,
  toyMode,
  plantedLilies,
  onPlantLilyAt,
  onTogglePlantedLily,
  lanterns,
  onPlaceLanternAt,
  onToggleLanternLit,
  paused,
  reducedMotion,
  introPlaying,
  onIntroRevealUi,
  onIntroFinish,
  quality,
  onQualityChange,
  wateringPulse,
  rainEnabled,
  photoMode,
  resetSignal,
  resetPropsSignal,
  onPropStateChange,
  onRoamChange,
  statsRef,
  inputChannelRef,
  onLilyBloom,
  onWaterGarden,
  onGust,
  onDiscover,
  onReady,
  arRequested,
  arActive,
  arOverlayRoot,
  arRecenterSignal,
  onArSessionStateChange,
  onArPlacedChange,
  onArSurfaceChange,
  onExitAr,
}: {
  wind: WindSystem;
  preset: TimePresetId;
  toolMode: ToolMode;
  toyMode: ToyMode;
  plantedLilies: SavedPlantedLily[];
  onPlantLilyAt: (x: number, z: number, maxAllowed: number) => boolean;
  onTogglePlantedLily: (id: string, nextOpen: boolean) => void;
  lanterns: SavedLantern[];
  onPlaceLanternAt: (x: number, z: number, maxAllowed: number) => boolean;
  onToggleLanternLit: (id: string) => void;
  paused: boolean;
  reducedMotion: boolean;
  introPlaying: boolean;
  onIntroRevealUi: () => void;
  onIntroFinish: () => void;
  quality: QualityTier;
  onQualityChange: (next: QualityTier) => void;
  wateringPulse: number;
  rainEnabled: boolean;
  photoMode: boolean;
  resetSignal: number;
  resetPropsSignal: number;
  onPropStateChange?: (anyTipped: boolean) => void;
  onRoamChange?: (roamed: boolean) => void;
  statsRef: React.MutableRefObject<DevStats>;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
  onLilyBloom: (id: number) => void;
  onWaterGarden: () => void;
  onGust: (normX: number, strength: number) => void;
  onDiscover?: (msg: string) => void;
  onReady?: () => void;
  arRequested: boolean;
  arActive: boolean;
  arOverlayRoot: HTMLElement | null;
  arRecenterSignal: number;
  onArSessionStateChange: (active: boolean) => void;
  onArPlacedChange: (placed: boolean) => void;
  onArSurfaceChange: (found: boolean) => void;
  onExitAr: (message?: string) => void;
}) {
  const { gl, scene, camera } = useThree();

  const pointerRef = useRef<PointerTelemetry>({
    x: 0,
    y: 0,
    ndcX: 0,
    ndcY: 0,
    worldX: 0.45,
    worldY: 0,
    worldZ: 0.25,
    speed: 0,
    inside: false,
    idleSeconds: 10,
    lastMoveTs: 0,
  });

  const lightStateRef = useRef<InterpolatedLightState>({
    nightFactor: preset === 'night' ? 1 : preset === 'evening' ? 0.36 : 0,
    fireflyAlpha: preset === 'night' ? 1 : preset === 'evening' ? 0.65 : 0,
    morningDew: preset === 'morning' ? 1 : 0,
    windowGlow: preset === 'night' ? 1 : preset === 'evening' ? 0.45 : 0,
    targetPreset: preset,
  });

  const uNightFactor = useMemo(
    () => ({ value: preset === 'night' ? 1 : preset === 'evening' ? 0.36 : 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const butterflyPosRef = useRef(new THREE.Vector3(0.45, 1.38, 0.35));
  const beePosRef = useRef(new THREE.Vector3(0.2, 1.05, 0.6));
  const holdTargetRef = useRef<THREE.Vector3 | null>(null);
  const introActiveRef = useRef(introPlaying);
  const introPoseRef = useRef(createInitialIntroPose());
  const wetnessRef = useRef(0);
  const plantHighlightRef = useRef(toolMode === 'plant' ? 1 : 0);
  plantHighlightRef.current = toolMode === 'plant' ? 1 : 0;
  const puffSignalRef = useRef({ pending: false, x: 0, z: 0 });
  const plantedHeadsRef = useRef<Array<{ active: boolean; pos: THREE.Vector3; bloom: number }>>(
    Array.from({ length: MAX_PLANTED_POOL }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      bloom: 0,
    }))
  );
  const litLanternsRef = useRef<LitLanternTarget[]>(
    Array.from({ length: MAX_LANTERN_POOL + 2 }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      glow: 0,
    }))
  );
  const toyStateRef = useRef(createInitialToyState());
  const knockedPropsRef = useRef(createKnockedPropsShared());
  const bloomValuesRef = useRef<number[]>(LILY_PLACEMENTS.map((l) => l.initialBloom));
  const worldRootRef = useRef<THREE.Group | null>(null);

  const readyCalledRef = useRef(false);
  const hdriReadyRef = useRef(false);
  const modelsReadyRef = useRef(false);
  const compilePrewarmedRef = useRef(false);
  const warmupFramesRef = useRef(0);
  const mountTsRef = useRef(performance.now());
  const qualityCtrlRef = useRef<AdaptiveQualityController | null>(null);
  if (!qualityCtrlRef.current) {
    qualityCtrlRef.current = new AdaptiveQualityController(quality);
  }
  const frameStatsRef = useRef({ samples: 0, totalMs: 0, lastTs: 0 });

  const lilyWorldPositions = useMemo(
    () =>
      LILY_PLACEMENTS.map(
        (l) => new THREE.Vector3(l.x, getTerrainHeight(l.x, l.z) + l.stemHeight, l.z)
      ),
    []
  );

  useEffect(() => {
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.info.autoReset = false;
    return () => {
      gl.info.autoReset = true;
    };
  }, [gl]);

  useEffect(() => {
    const win = window as unknown as { __gardenSavePhoto?: () => string | null };
    win.__gardenSavePhoto = () => {
      gl.render(scene, camera);
      return gl.domElement.toDataURL('image/png');
    };
    return () => {
      delete win.__gardenSavePhoto;
    };
  }, [gl, scene, camera]);

  const handleGroundRipple = useCallback(
    (x: number, z: number) => {
      wind.injectRing(x, z, 1.25);
    },
    [wind]
  );

  const handleHoldFocus = useCallback((target: THREE.Vector3 | null) => {
    holdTargetRef.current = target;
  }, []);

  const handleHdriReady = useCallback(() => {
    hdriReadyRef.current = true;
  }, []);

  const handleModelsReady = useCallback(() => {
    modelsReadyRef.current = true;
  }, []);

  const handleGroundAction = useCallback(
    (x: number, _y: number, z: number) => {
      if (toolMode === 'plant') {
        const plantedOk = onPlantLilyAt(x, z, quality.maxPlantedLilies);
        if (plantedOk) {
          puffSignalRef.current.x = x;
          puffSignalRef.current.z = z;
          puffSignalRef.current.pending = true;
        }
        return true;
      }
      if (toolMode === 'lanterns') {
        onPlaceLanternAt(x, z, quality.maxLanterns);
        return true;
      }
      return false;
    },
    [toolMode, onPlantLilyAt, onPlaceLanternAt, quality.maxPlantedLilies, quality.maxLanterns]
  );

  useFrame(() => {
    gl.info.reset();
  }, -1);

  useFrame(() => {
    const rStats = gl.info.render as unknown as {
      calls: number;
      drawCalls?: number;
      triangles: number;
    };
    statsRef.current.calls = rStats.drawCalls ?? rStats.calls;
    statsRef.current.triangles = rStats.triangles;
    statsRef.current.tier = quality.label;
    statsRef.current.renderer = getActiveRendererBackend();
  }, -2);

  useFrame((_, dt) => {
    const now = performance.now();
    if (!paused && !arActive) {
      wind.update(Math.min(dt, 0.05), reducedMotion);
      const st = frameStatsRef.current;
      if (st.lastTs > 0) {
        const frameMs = Math.min(500, now - st.lastTs);
        st.totalMs += frameMs;
        st.samples += 1;
        if (st.samples >= 24) {
          const avg = st.totalMs / st.samples;
          st.samples = 0;
          st.totalMs = 0;

          statsRef.current.frameMs = avg;
          statsRef.current.fps = avg > 0 ? Math.min(240, 1000 / avg) : 0;

          const nextTier = qualityCtrlRef.current?.evaluate(avg, now);
          if (nextTier) onQualityChange(nextTier);
        }
      }
      st.lastTs = now;
    } else {
      frameStatsRef.current.lastTs = 0;
    }

    // Wait until HDRI, GLTFs, shader compile & 2 warmup frames finish so zero blue/black patches flash
    if (!readyCalledRef.current) {
      const elapsedReady = now - mountTsRef.current;
      const assetsSettled = (hdriReadyRef.current && modelsReadyRef.current) || elapsedReady > 2600;
      if (assetsSettled && !compilePrewarmedRef.current) {
        compilePrewarmedRef.current = true;
        try {
          if (!isWebGpuRenderer(gl)) {
            (gl as { compile?: (s: THREE.Scene, c: THREE.Camera) => void }).compile?.(scene, camera);
          }
        } catch {
          // Ignore synchronous compile failures if context differs
        }
      }
      if (compilePrewarmedRef.current) {
        warmupFramesRef.current += 1;
        if (warmupFramesRef.current >= 2) {
          readyCalledRef.current = true;
          onReady?.();
        }
      }
    }
  });

  return (
    <>
      {!arActive && <color attach="background" args={['#1d2715']} />}
      <group ref={worldRootRef} name="hortus-world" visible={!arActive}>
        <CinematicIntro
          wind={wind}
          active={introPlaying}
          paused={paused || arActive}
          introActiveRef={introActiveRef}
          introPoseRef={introPoseRef}
          onRevealUi={onIntroRevealUi}
          onFinish={onIntroFinish}
        />
        <CameraController
          paused={paused || arActive}
          reducedMotion={reducedMotion}
          holdTargetRef={holdTargetRef}
          introActiveRef={introActiveRef}
          introPoseRef={introPoseRef}
          pointerRef={pointerRef}
          inputChannelRef={inputChannelRef}
          toyStateRef={toyStateRef}
          resetSignal={resetSignal}
          onRoamChange={onRoamChange}
        />
        <WindInteraction
          wind={wind}
          paused={paused || arActive}
          introActiveRef={introActiveRef}
          pointerRef={pointerRef}
          inputChannelRef={inputChannelRef}
          toyStateRef={toyStateRef}
          onGust={onGust}
          onGroundAction={handleGroundAction}
          onGroundRipple={handleGroundRipple}
        />

        <SkyAndLighting
          preset={preset}
          lightStateRef={lightStateRef}
          uNightFactor={uNightFactor}
          shadowMapSize={quality.shadowMapSize}
          cloudDrift={!reducedMotion}
          arActive={arActive}
          onHdriReady={handleHdriReady}
        />

      <Terrain
        wetnessRef={wetnessRef}
        lightStateRef={lightStateRef}
        plantHighlightRef={plantHighlightRef}
      />
      <Grass wind={wind} grassScale={quality.grassScale} uNightFactor={uNightFactor} />

      <LilyGardenBed
        wind={wind}
        lightStateRef={lightStateRef}
        uNightFactor={uNightFactor}
        wetnessRef={wetnessRef}
        pointerRef={pointerRef}
        inputChannelRef={inputChannelRef}
        bloomValuesRef={bloomValuesRef}
        onAnyBloom={onLilyBloom}
        onHoldFocus={handleHoldFocus}
        paused={paused || arActive}
      />

      <PlantedLilies
        wind={wind}
        uNightFactor={uNightFactor}
        lightStateRef={lightStateRef}
        savedLilies={plantedLilies}
        puffSignalRef={puffSignalRef}
        plantedHeadsRef={plantedHeadsRef}
        paused={paused || arActive}
        onToggleOpen={onTogglePlantedLily}
        onBloomUnlock={onLilyBloom}
      />

      <GardenEnvironment
        wind={wind}
        lightStateRef={lightStateRef}
        onModelsReady={handleModelsReady}
      />

      <Lanterns
        wind={wind}
        lightStateRef={lightStateRef}
        lanterns={lanterns}
        maxLanternLights={quality.maxLanternLights}
        litLanternsRef={litLanternsRef}
        paused={paused || arActive}
        onToggleLanternLit={onToggleLanternLit}
      />

      <KnockableProps
        sharedRef={knockedPropsRef}
        toyStateRef={toyStateRef}
        wetnessRef={wetnessRef}
        resetPropsSignal={resetPropsSignal}
        paused={paused || arActive}
        onWaterGarden={onWaterGarden}
        onPropStateChange={onPropStateChange}
        onDiscover={onDiscover}
      />

      <CatToys
        toyMode={toyMode}
        toyStateRef={toyStateRef}
        pointerRef={pointerRef}
        paused={paused || arActive}
        onDiscover={onDiscover}
      />

      <GardenCat
        wind={wind}
        pointerRef={pointerRef}
        inputChannelRef={inputChannelRef}
        knockedPropsRef={knockedPropsRef}
        litLanternsRef={litLanternsRef}
        butterflyPosRef={butterflyPosRef}
        beePosRef={beePosRef}
        lightStateRef={lightStateRef}
        toyStateRef={toyStateRef}
        paused={paused || arActive}
        onDiscover={onDiscover}
      />

      <Butterfly
        wind={wind}
        pointerRef={pointerRef}
        inputChannelRef={inputChannelRef}
        lilyPositions={lilyWorldPositions}
        bloomValuesRef={bloomValuesRef}
        plantedHeadsRef={plantedHeadsRef}
        butterflyPosRef={butterflyPosRef}
        paused={paused || arActive}
      />
      <Bee
        lilyPositions={lilyWorldPositions}
        beePosRef={beePosRef}
        paused={paused || arActive}
        onDiscover={onDiscover}
      />
      <Ladybug paused={paused || arActive} onDiscover={onDiscover} />
      <WallBird paused={paused || arActive} onDiscover={onDiscover} />
      <Dragonfly paused={paused || arActive} />
      <WallSnail paused={paused || arActive} onDiscover={onDiscover} />

      <PollenMotes
        lightStateRef={lightStateRef}
        inputChannelRef={inputChannelRef}
        paused={paused || arActive}
      />
      <CanopyDrifters wind={wind} paused={paused || arActive} />
      <Fireflies
        lightStateRef={lightStateRef}
        inputChannelRef={inputChannelRef}
        litLanternsRef={litLanternsRef}
        paused={paused || arActive}
      />

      <WeatherAndWater
        wateringPulse={wateringPulse}
        rainEnabled={rainEnabled}
        wetnessRef={wetnessRef}
        paused={paused || arActive}
      />

      <HandRing inputChannelRef={inputChannelRef} />
      </group>

      {!arActive && (
        <PostProcessing
          quality={quality}
          lightStateRef={lightStateRef}
          holdTargetRef={holdTargetRef}
          introActiveRef={introActiveRef}
          introPoseRef={introPoseRef}
          photoMode={photoMode}
        />
      )}

      {arRequested && (
        <Suspense fallback={null}>
          <LazyArSessionController
            worldRootRef={worldRootRef}
            overlayRoot={arOverlayRoot}
            onSessionStateChange={onArSessionStateChange}
            onPlacedChange={onArPlacedChange}
            onSurfaceChange={onArSurfaceChange}
            onExit={onExitAr}
            recenterSignal={arRecenterSignal}
          />
        </Suspense>
      )}
    </>
  );
}

interface GardenSceneProps {
  preset: TimePresetId;
  toolMode: ToolMode;
  toyMode: ToyMode;
  plantedLilies: SavedPlantedLily[];
  onPlantLilyAt: (x: number, z: number, maxAllowed: number) => boolean;
  onTogglePlantedLily: (id: string, nextOpen: boolean) => void;
  lanterns: SavedLantern[];
  onPlaceLanternAt: (x: number, z: number, maxAllowed: number) => boolean;
  onToggleLanternLit: (id: string) => void;
  paused: boolean;
  reducedMotion: boolean;
  introPlaying: boolean;
  onIntroRevealUi: () => void;
  onIntroFinish: () => void;
  wateringPulse: number;
  rainEnabled: boolean;
  photoMode: boolean;
  resetSignal: number;
  resetPropsSignal: number;
  onPropStateChange?: (anyTipped: boolean) => void;
  onRoamChange?: (roamed: boolean) => void;
  inputChannelRef?: React.MutableRefObject<SharedInputChannel>;
  statsRef: React.MutableRefObject<DevStats>;
  onGust: (normX: number, strength: number) => void;
  onLilyBloom: (id: number) => void;
  onWaterGarden: () => void;
  onDiscover?: (msg: string) => void;
  onContextLost: () => void;
  onProgress?: (progress: number, active: boolean) => void;
  onSceneReady?: () => void;
  arRequested: boolean;
  arSupported?: boolean;
  arActive: boolean;
  arOverlayRoot: HTMLElement | null;
  arRecenterSignal: number;
  onArSessionStateChange: (active: boolean) => void;
  onArPlacedChange: (placed: boolean) => void;
  onArSurfaceChange: (found: boolean) => void;
  onExitAr: (message?: string) => void;
}

export const GardenScene: React.FC<GardenSceneProps> = ({
  preset,
  toolMode,
  toyMode,
  plantedLilies,
  onPlantLilyAt,
  onTogglePlantedLily,
  lanterns,
  onPlaceLanternAt,
  onToggleLanternLit,
  paused,
  reducedMotion,
  introPlaying,
  onIntroRevealUi,
  onIntroFinish,
  wateringPulse,
  rainEnabled,
  photoMode,
  resetSignal,
  resetPropsSignal,
  onPropStateChange,
  onRoamChange,
  inputChannelRef: externalInputChannelRef,
  statsRef,
  onGust,
  onLilyBloom,
  onWaterGarden,
  onDiscover,
  onContextLost,
  onProgress,
  onSceneReady,
  arRequested,
  arSupported = false,
  arActive,
  arOverlayRoot,
  arRecenterSignal,
  onArSessionStateChange,
  onArPlacedChange,
  onArSurfaceChange,
  onExitAr,
}) => {
  const [quality, setQuality] = useState<QualityTier>(() => detectQualityTier());
  const [viewport, setViewport] = useState(() => ({ width: innerWidth, height: innerHeight }));
  useEffect(() => {
    const resize = (): void => setViewport({ width: innerWidth, height: innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const pixelBudget = quality.label === 'low' ? 900000 : 1800000;
  const renderDpr = Math.max(0.5, Math.min(quality.dpr, Math.sqrt(pixelBudget / (viewport.width * viewport.height))));
  const [canvasKey, setCanvasKey] = useState<number>(0);
  const [forceWebglFallback, setForceWebglFallback] = useState<boolean>(false);
  const wind = useMemo(() => new WindSystem(), []);
  const fallbackInputChannelRef = useRef<SharedInputChannel>(createSharedInputChannel());
  const inputChannelRef = externalInputChannelRef ?? fallbackInputChannelRef;

  const handleBackendResolved = useCallback(
    (backend: RendererBackend) => {
      statsRef.current.renderer = backend;
    },
    [statsRef]
  );

  const handleWebGpuDeviceLost = useCallback(() => {
    setForceWebglFallback(true);
    setCanvasKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!onProgress) return;
    const mgr = THREE.DefaultLoadingManager;
    const prev = mgr.onProgress;
    mgr.onProgress = (_url, loaded, total) => {
      if (total > 0) {
        queueMicrotask(() => onProgress(loaded / total, loaded < total));
      }
    };
    return () => {
      mgr.onProgress = prev;
    };
  }, [onProgress]);

  useEffect(() => () => wind.dispose(), [wind]);

  const handleGust = useCallback(
    (normX: number, strength: number) => {
      wind.injectGust(normX, strength);
      onGust(normX, strength);
    },
    [wind, onGust]
  );

  useEffect(() => {
    const win = window as unknown as {
      __gardenGust?: (n: number, s: number) => void;
    };
    win.__gardenGust = handleGust;
    return () => {
      delete win.__gardenGust;
    };
  }, [handleGust]);

  return (
    <Canvas
      key={canvasKey}
      shadows={quality.label === 'low' ? false : { type: quality.shadowType }}
      gl={({ canvas }) =>
        createGardenRenderer({
          canvas: canvas as HTMLCanvasElement,
          alpha: true,
          antialias: quality.antialias,
          shadowType: quality.shadowType,
          forceWebgl: forceWebglFallback,
          onBackendResolved: handleBackendResolved,
          onWebGpuDeviceLost: handleWebGpuDeviceLost,
        })
      }
      dpr={[0.5, renderDpr]}
      camera={{ fov: 38, near: 0.1, far: 180 }}
      style={{ width: '100%', height: '100%' }}
      frameloop={paused && !arActive ? 'never' : 'always'}
      onCreated={({ gl }) => {
        if (!isWebGpuRenderer(gl)) {
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            onContextLost();
          });
        }
      }}
    >
      <SceneInner
        wind={wind}
        preset={preset}
        toolMode={toolMode}
        toyMode={toyMode}
        plantedLilies={plantedLilies}
        onPlantLilyAt={onPlantLilyAt}
        onTogglePlantedLily={onTogglePlantedLily}
        lanterns={lanterns}
        onPlaceLanternAt={onPlaceLanternAt}
        onToggleLanternLit={onToggleLanternLit}
        paused={paused || arActive}
        reducedMotion={reducedMotion}
        introPlaying={introPlaying}
        onIntroRevealUi={onIntroRevealUi}
        onIntroFinish={onIntroFinish}
        quality={quality}
        onQualityChange={setQuality}
        wateringPulse={wateringPulse}
        rainEnabled={rainEnabled}
        photoMode={photoMode}
        resetSignal={resetSignal}
        resetPropsSignal={resetPropsSignal}
        onPropStateChange={onPropStateChange}
        onRoamChange={onRoamChange}
        statsRef={statsRef}
        inputChannelRef={inputChannelRef}
        onLilyBloom={onLilyBloom}
        onWaterGarden={onWaterGarden}
        onGust={handleGust}
        onDiscover={onDiscover}
        onReady={onSceneReady}
        arRequested={arRequested}
        arActive={arActive}
        arOverlayRoot={arOverlayRoot}
        arRecenterSignal={arRecenterSignal}
        onArSessionStateChange={onArSessionStateChange}
        onArPlacedChange={onArPlacedChange}
        onArSurfaceChange={onArSurfaceChange}
        onExitAr={onExitAr}
      />
    </Canvas>
  );
};

export default React.memo(GardenScene);
