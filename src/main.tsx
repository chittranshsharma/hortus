import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SITE_NAME, type TimePresetId } from './config';
import type { DevStats, ToolMode, ToyMode } from './garden3d/types';
import {
  createSharedInputChannel,
  type SharedInputChannel,
} from './garden3d/InputIntents';
import {
  probeFeatureCapabilities,
  type FeatureFlagsState,
} from './features/FeatureRegistry';
import { FeatureErrorBoundary } from './features/FeatureErrorBoundary';
import {
  loadHortusState,
  saveHortusState,
  type SavedLantern,
  type SavedPlantedLily,
} from './utils/storage';
import {
  LILY_PLACEMENTS,
  canPlaceLanternAt,
  canPlantAtSpot,
  createLanternSeed,
  createPlantedSeed,
} from './garden3d/gardenLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FallbackGarden } from './components/FallbackGarden';
import { LoadingScreen } from './components/LoadingScreen';
import { GardenOverlay } from './components/GardenOverlay';
import { DevStatsOverlay } from './components/DevStatsOverlay';
import { MobileJoystick } from './components/MobileJoystick';
import { requestGardenAr } from './features/ar/sessionRequest';
import { gardenAudio } from './features/audio/GardenAudio';
import './style.css';

const LazyGardenScene = React.lazy(() => import('./garden3d/GardenScene'));
const LazyBreathPill = React.lazy(() => import('./features/breath/BreathPill'));
const LazyHandPill = React.lazy(() => import('./features/hand/HandPill'));
const LazyArOverlayHud = React.lazy(() => import('./features/ar/ArOverlayHud'));

function checkWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

const App: React.FC = () => {
  const [initialSaved] = useState(loadHortusState);
  const initialSavedRef = useRef(initialSaved);
  const [webglOk, setWebglOk] = useState<boolean>(checkWebGL);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadProgress, setLoadProgress] = useState<number>(0.08);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [preset, setPreset] = useState<TimePresetId>(initialSavedRef.current.preset);
  const [toolMode, setToolMode] = useState<ToolMode>('none');
  const [toyMode, setToyMode] = useState<ToyMode>('none');
  const [plantedLilies, setPlantedLilies] = useState<SavedPlantedLily[]>(
    initialSavedRef.current.plantedLilies
  );
  const [lanterns, setLanterns] = useState<SavedLantern[]>(
    initialSavedRef.current.lanterns
  );
  const [wateringPulse, setWateringPulse] = useState<number>(0);
  const [rainEnabled, setRainEnabled] = useState<boolean>(false);
  const [photoMode, setPhotoMode] = useState<boolean>(false);
  const [roamed, setRoamed] = useState<boolean>(false);
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [resetPropsSignal, setResetPropsSignal] = useState<number>(0);
  const [anyPropsTipped, setAnyPropsTipped] = useState<boolean>(false);
  const [introPlaying, setIntroPlaying] = useState<boolean>(false);
  const [introUiRevealed, setIntroUiRevealed] = useState<boolean>(false);
  const initialIntroStartedRef = useRef<boolean>(false);
  const [devStatsOpen, setDevStatsOpen] = useState<boolean>(false);
  const [discoveryText, setDiscoveryText] = useState<string | null>(null);
  const [hintVisible, setHintVisible] = useState<boolean>(true);
  const [reduced, setReduced] = useState<boolean>(() =>
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const discoveryTimerRef = useRef<number | null>(null);
  const inputChannelRef = useRef<SharedInputChannel>(createSharedInputChannel());
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagsState>({
    breathSupported: false,
    handSupported: false,
    arSupported: false,
    webgpuSupported: false,
  });
  const [breathEnabled, setBreathEnabled] = useState<boolean>(false);
  const [handEnabled, setHandEnabled] = useState<boolean>(false);
  const [arRequested, setArRequested] = useState<boolean>(false);
  const [arActive, setArActive] = useState<boolean>(false);
  const [arSurfaceFound, setArSurfaceFound] = useState(false);
  const [arPlaced, setArPlaced] = useState<boolean>(false);
  const [arRecenterSignal, setArRecenterSignal] = useState<number>(0);
  const [arOverlayEl, setArOverlayEl] = useState<HTMLDivElement | null>(null);
  const statsRef = useRef<DevStats>({
    fps: 60,
    frameMs: 16.6,
    calls: 0,
    triangles: 0,
    tier: 'high',
    renderer: 'webgl2',
  });

  useEffect(() => {
    document.title = SITE_NAME;
    void probeFeatureCapabilities().then(setFeatureFlags);
  }, []);

  useEffect(() => {
    const curr = loadHortusState();
    saveHortusState({ ...curr, preset, plantedLilies, lanterns });
  }, [preset, plantedLilies, lanterns]);

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (): void => setReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!webglOk) {
      setLoading(false);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (): void => {
      const elapsed = performance.now() - start;
      setLoadProgress((prev) => Math.max(prev, Math.min(0.95, elapsed / 2200)));
      if (elapsed >= 5500) {
        setLoadProgress(1);
        setLoading(false);
      } else {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [webglOk]);

  useEffect(() => {
    const handler = (): void => { setPaused(document.hidden); gardenAudio.visibility(document.hidden); };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!initialIntroStartedRef.current) {
      initialIntroStartedRef.current = true;
      if (!reduced && webglOk) {
        setIntroUiRevealed(false);
        setIntroPlaying(true);
      } else {
        setIntroUiRevealed(true);
        setIntroPlaying(false);
      }
    }
    const id = window.setTimeout(() => setHintVisible(false), 12000);
    return () => clearTimeout(id);
  }, [loading, reduced, webglOk]);

  // Global keyboard shortcuts: Escape (skip intro / exit photo mode), Backtick / F3 (dev stats)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && introPlaying) {
        setIntroPlaying(false);
        setIntroUiRevealed(true);
      } else if (e.key === 'Escape' && photoMode) {
        setPhotoMode(false);
      } else if (e.key === '`' || e.key === '~' || e.key === 'F3') {
        e.preventDefault();
        setDevStatsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photoMode, introPlaying]);

  useEffect(() => {
    return () => {
      if (discoveryTimerRef.current !== null) clearTimeout(discoveryTimerRef.current);
    };
  }, []);

  const handleProgress = useCallback((progress: number, active: boolean) => {
    queueMicrotask(() => {
      setLoadProgress((prev) => Math.max(prev, Math.min(0.98, progress)));
      if (!active && progress >= 0.99) {
        setLoadProgress(1);
        setLoading(false);
      }
    });
  }, []);

  const handleSceneReady = useCallback(() => {
    setLoadProgress(1);
    setLoading(false);
  }, []);

  const handleContextLost = useCallback(() => {
    setWebglOk(false);
    setLoading(false);
  }, []);

  const handleLilyBloom = useCallback((_id: number) => {}, []);

  const handleDiscover = useCallback((msg: string) => {
    setDiscoveryText(msg);
    if (discoveryTimerRef.current !== null) clearTimeout(discoveryTimerRef.current);
    discoveryTimerRef.current = window.setTimeout(() => setDiscoveryText(null), 4200);
  }, []);

  const handleGust = useCallback(() => {}, []);

  const handleSendBreeze = useCallback(() => {
    (window as unknown as { __gardenGust?: (n: number, s: number) => void }).__gardenGust?.(
      0.5,
      1.6
    );
  }, []);

  const handleWaterGarden = useCallback(() => {
    setWateringPulse((p) => p + 1);
    handleDiscover('Cool water darkens the soil and leaves fresh dew on the lilies.');
  }, [handleDiscover]);

  const handleToggleRain = useCallback(() => {
    setRainEnabled((r) => !r);
  }, []);

  const handleToggleToy = useCallback(
    (nextToy: ToyMode) => {
      setToyMode(nextToy);
      if (nextToy !== 'none') {
        setToolMode(nextToy);
      } else if (toolMode === 'ball' || toolMode === 'feather') {
        setToolMode('none');
      }
      if (nextToy === 'ball') {
        handleDiscover('Yarn ball tossed into the grass — drag or tap it for the cat.');
      } else if (nextToy === 'feather') {
        handleDiscover('Feather wand ready — wave your cursor near the cat.');
      }
    },
    [handleDiscover, toolMode]
  );

  const handleToggleTool = useCallback(
    (nextTool: ToolMode) => {
      setToolMode(nextTool);
      if (nextTool === 'plant') {
        setToyMode('none');
        handleDiscover('Tap highlighted dark loam soil in any garden bed to plant a lily bulb.');
      } else if (nextTool === 'lanterns') {
        setToyMode('none');
        if (preset === 'morning' || preset === 'afternoon') {
          handleDiscover(
            'Tap the ground to place lanterns — their warm candlelights awaken automatically at Evening and Night.'
          );
        } else {
          handleDiscover('Tap grass or path edges to set brass lanterns down, or tap one to toggle its flame.');
        }
      }
    },
    [handleDiscover, preset]
  );

  const plantedRef = useRef(plantedLilies);
  plantedRef.current = plantedLilies;
  const lanternsRef = useRef(lanterns);
  lanternsRef.current = lanterns;

  const handlePlantLilyAt = useCallback(
    (x: number, z: number, maxAllowed: number): boolean => {
      const current = plantedRef.current;
      if (current.length >= maxAllowed) {
        handleDiscover(`The garden beds hold ${maxAllowed} planted lilies cleanly at this quality tier.`);
        return false;
      }
      if (!canPlantAtSpot(x, z, LILY_PLACEMENTS, current)) {
        handleDiscover('Choose open dark soil in the flower beds away from paths and other lilies.');
        return false;
      }
      const nextLily = createPlantedSeed(x, z);
      setPlantedLilies((prev) => [...prev, nextLily]);
      handleDiscover('Bulb nestled into warm soil — watch it sprout and unfurl.');
      return true;
    },
    [handleDiscover]
  );

  const handleTogglePlantedLily = useCallback((id: string, nextOpen: boolean) => {
    setPlantedLilies((prev) => prev.map((l) => (l.id === id ? { ...l, open: nextOpen } : l)));
  }, []);

  const handleClearPlanted = useCallback(() => {
    setPlantedLilies([]);
    handleDiscover('Planted lilies cleared cleanly from the beds.');
  }, [handleDiscover]);

  const handlePlaceLanternAt = useCallback(
    (x: number, z: number, maxAllowed: number): boolean => {
      const current = lanternsRef.current;
      if (current.length >= maxAllowed) {
        handleDiscover(`Up to ${maxAllowed} brass lanterns can rest in the garden at this quality tier.`);
        return false;
      }
      if (!canPlaceLanternAt(x, z, current)) {
        handleDiscover('Choose open ground or path edge away from the cottage walls and other lanterns.');
        return false;
      }
      const nextLantern = createLanternSeed(x, z);
      setLanterns((prev) => [...prev, nextLantern]);
      if (preset === 'morning' || preset === 'afternoon') {
        handleDiscover('Lantern placed — switch to Evening or Night to watch it glow.');
      } else {
        handleDiscover('Warm lantern lit in the grass — tap it any time to extinguish or relight.');
      }
      return true;
    },
    [handleDiscover, preset]
  );

  const handleToggleLanternLit = useCallback((id: string) => {
    setLanterns((prev) => prev.map((l) => (l.id === id ? { ...l, lit: !l.lit } : l)));
  }, []);

  const handleClearLanterns = useCallback(() => {
    setLanterns([]);
    handleDiscover('Placed lanterns cleared from the garden.');
  }, [handleDiscover]);

  const handleTogglePhotoMode = useCallback(() => {
    setPhotoMode((p) => !p);
  }, []);

  const handleSavePhoto = useCallback(() => {
    const dataUrl = (
      window as unknown as { __gardenSavePhoto?: () => string | null }
    ).__gardenSavePhoto?.();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `hortus-${preset}.png`;
    link.href = dataUrl;
    link.click();
  }, [preset]);

  const handleResetView = useCallback(() => {
    setResetSignal((s) => s + 1);
    setRoamed(false);
  }, []);

  const handleResetProps = useCallback(() => {
    setResetPropsSignal((s) => s + 1);
    setAnyPropsTipped(false);
    handleDiscover('Garden pot, can, and bucket set back upright.');
  }, [handleDiscover]);

  const handleIntroRevealUi = useCallback(() => {
    setIntroUiRevealed(true);
  }, []);

  const handleIntroFinish = useCallback(() => {
    setIntroPlaying(false);
    setIntroUiRevealed(true);
  }, []);

  const handleSkipIntro = useCallback(() => {
    setIntroPlaying(false);
    setIntroUiRevealed(true);
  }, []);

  const handleReplayIntro = useCallback(() => {
    if (reduced) return;
    setPhotoMode(false);
    setRoamed(false);
    setIntroUiRevealed(false);
    setIntroPlaying(true);
  }, [reduced]);

  const handleToggleSound = useCallback(() => {
    void gardenAudio.toggle().then(setSoundEnabled).catch(() => handleDiscover('Sound could not start. Tap Sound to try again.'));
  }, [handleDiscover]);

  const handleToggleBreath = useCallback(() => {
    setBreathEnabled((prev) => {
      const next = !prev;
      if (next) {
        handleDiscover('Blow gently into your microphone to send a breeze through the garden.');
      }
      return next;
    });
  }, [handleDiscover]);
  const handleDisableBreath = useCallback(
    (errMsg?: string) => {
      setBreathEnabled(false);
      if (errMsg) handleDiscover(errMsg);
    },
    [handleDiscover]
  );
  const handleToggleHand = useCallback(() => {
    setHandEnabled((prev) => {
      const next = !prev;
      if (next) {
        handleDiscover('Raise a hand to sweep grass wind, pinch lilies, perch the butterfly, or pet the cat.');
      }
      return next;
    });
  }, [handleDiscover]);
  const handleDisableHand = useCallback(
    (errMsg?: string) => {
      setHandEnabled(false);
      if (errMsg) handleDiscover(errMsg);
    },
    [handleDiscover]
  );
  const handleStartAr = useCallback(() => {
    if (arRequested) return;
    setPhotoMode(false);
    setHandEnabled(false);
    setBreathEnabled(false);
    const request = requestGardenAr(arOverlayEl);
    setArRequested(true);
    void request.catch((error: unknown) => {
      setArRequested(false);
      handleDiscover(error instanceof Error ? error.message : 'AR could not start. Allow camera access and try again.');
    });
  }, [arRequested, arOverlayEl, handleDiscover]);
  const handleExitAr = useCallback(
    (errMsg?: string) => {
      setArRequested(false);
      setArActive(false);
      setArPlaced(false);
      if (errMsg) handleDiscover(errMsg);
    },
    [handleDiscover]
  );
  const handleRecenterAr = useCallback(() => {
    setArRecenterSignal((n) => n + 1);
  }, []);

  return (
    <div
      className={`garden-root${reduced ? ' reduced-motion' : ''}`}
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        if (introPlaying && !(e.target as HTMLElement).closest('button')) {
          handleSkipIntro();
        }
      }}
    >
      {webglOk ? (
        <ErrorBoundary fallback={<FallbackGarden />}>
          <Suspense fallback={null}>
            <LazyGardenScene
              preset={preset}
              toolMode={toolMode}
              toyMode={toyMode}
              plantedLilies={plantedLilies}
              onPlantLilyAt={handlePlantLilyAt}
              onTogglePlantedLily={handleTogglePlantedLily}
              lanterns={lanterns}
              onPlaceLanternAt={handlePlaceLanternAt}
              onToggleLanternLit={handleToggleLanternLit}
              paused={paused}
              reducedMotion={reduced}
              introPlaying={introPlaying}
              onIntroRevealUi={handleIntroRevealUi}
              onIntroFinish={handleIntroFinish}
              wateringPulse={wateringPulse}
              rainEnabled={rainEnabled}
              photoMode={photoMode}
              resetSignal={resetSignal}
              resetPropsSignal={resetPropsSignal}
              onPropStateChange={setAnyPropsTipped}
              onRoamChange={setRoamed}
              inputChannelRef={inputChannelRef}
              statsRef={statsRef}
              onGust={handleGust}
              onLilyBloom={handleLilyBloom}
              onWaterGarden={handleWaterGarden}
              onDiscover={handleDiscover}
              onContextLost={handleContextLost}
              onProgress={handleProgress}
              onSceneReady={handleSceneReady}
              arRequested={arRequested}
              arSupported={featureFlags.arSupported}
              arActive={arActive}
              arOverlayRoot={arOverlayEl}
              arRecenterSignal={arRecenterSignal}
              onArSessionStateChange={setArActive}
              onArPlacedChange={setArPlaced}
              onArSurfaceChange={setArSurfaceFound}
              onExitAr={handleExitAr}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <FallbackGarden />
      )}

      <LoadingScreen progress={loadProgress} visible={loading} />

      <DevStatsOverlay statsRef={statsRef} visible={devStatsOpen} />

      {breathEnabled && !photoMode && (
        <FeatureErrorBoundary name="Mic wind" onFailure={handleDisableBreath}>
          <Suspense fallback={null}>
            <LazyBreathPill
              active={breathEnabled}
              paused={paused}
              inputChannelRef={inputChannelRef}
              onDisable={handleDisableBreath}
            />
          </Suspense>
        </FeatureErrorBoundary>
      )}

      {handEnabled && !photoMode && (
        <FeatureErrorBoundary name="Hand tracking" onFailure={handleDisableHand}>
          <Suspense fallback={null}>
            <LazyHandPill
              active={handEnabled}
              paused={paused}
              inputChannelRef={inputChannelRef}
              onDisable={handleDisableHand}
            />
          </Suspense>
        </FeatureErrorBoundary>
      )}

      <div ref={setArOverlayEl} className={`ar-overlay-root${arActive ? ' is-active' : ''}`}>
        {arRequested && (
          <FeatureErrorBoundary name="Tabletop AR" onFailure={handleExitAr}>
            <Suspense fallback={null}>
              <LazyArOverlayHud
                placed={arPlaced}
                surfaceFound={arSurfaceFound}
                onRecenter={handleRecenterAr}
                onExit={() => handleExitAr()}
              />
            </Suspense>
          </FeatureErrorBoundary>
        )}
      </div>

      {!arActive && (
        <MobileJoystick
          visible={!loading && !introPlaying && !photoMode}
          inputChannelRef={inputChannelRef}
        />
      )}

      {!arActive && (
        <GardenOverlay
        preset={preset}
        toolMode={toolMode}
        toyMode={toyMode}
        plantedCount={plantedLilies.length}
        lanternCount={lanterns.length}
        anyPropsTipped={anyPropsTipped}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        breathSupported={featureFlags.breathSupported}
        breathEnabled={breathEnabled}
        handSupported={featureFlags.handSupported}
        handEnabled={handEnabled}
        arSupported={featureFlags.arSupported}
        rainEnabled={rainEnabled}
        photoMode={photoMode}
        roamed={roamed}
        introPlaying={introPlaying}
        introUiRevealed={introUiRevealed}
        hintVisible={hintVisible}
        discoveryText={discoveryText}
        ready={!loading}
        onPresetChange={setPreset}
        onToggleTool={handleToggleTool}
        onToggleToy={handleToggleToy}
        onClearPlanted={handleClearPlanted}
        onClearLanterns={handleClearLanterns}
        onResetProps={handleResetProps}
        onToggleBreath={handleToggleBreath}
        onToggleHand={handleToggleHand}
        onStartAr={handleStartAr}
        onSendBreeze={handleSendBreeze}
        onWaterGarden={handleWaterGarden}
        onToggleRain={handleToggleRain}
        onTogglePhotoMode={handleTogglePhotoMode}
        onSavePhoto={handleSavePhoto}
        onResetView={handleResetView}
        onSkipIntro={handleSkipIntro}
        onReplayIntro={handleReplayIntro}
        />
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
