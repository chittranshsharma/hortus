import React from 'react';
import { SITE_NAME, TIME_PRESETS, type TimePresetId } from '../config';
import type { ToolMode, ToyMode } from '../garden3d/types';

interface GardenOverlayProps {
  preset: TimePresetId;
  toolMode: ToolMode;
  toyMode: ToyMode;
  plantedCount: number;
  lanternCount: number;
  anyPropsTipped: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  breathSupported: boolean;
  breathEnabled: boolean;
  handSupported: boolean;
  handEnabled: boolean;
  arSupported: boolean;
  rainEnabled: boolean;
  photoMode: boolean;
  roamed: boolean;
  introPlaying: boolean;
  introUiRevealed: boolean;
  hintVisible: boolean;
  discoveryText: string | null;
  ready: boolean;
  onPresetChange: (nextPreset: TimePresetId) => void;
  onToggleTool: (nextTool: ToolMode) => void;
  onToggleToy: (nextToy: ToyMode) => void;
  onClearPlanted: () => void;
  onClearLanterns: () => void;
  onResetProps: () => void;
  onToggleBreath: () => void;
  onToggleHand: () => void;
  onStartAr: () => void;
  onSendBreeze: () => void;
  onWaterGarden: () => void;
  onToggleRain: () => void;
  onTogglePhotoMode: () => void;
  onSavePhoto: () => void;
  onResetView: () => void;
  onSkipIntro: () => void;
  onReplayIntro: () => void;
}

export const GardenOverlay: React.FC<GardenOverlayProps> = React.memo(
  function GardenOverlay({
    preset,
    toolMode,
    toyMode,
    plantedCount,
    lanternCount,
    anyPropsTipped,
    soundEnabled,
    onToggleSound,
    breathSupported,
    breathEnabled,
    handSupported,
    handEnabled,
    arSupported,
    rainEnabled,
    photoMode,
    roamed,
    introPlaying,
    introUiRevealed,
    hintVisible,
    discoveryText,
    ready,
    onPresetChange,
    onToggleTool,
    onToggleToy,
    onClearPlanted,
    onClearLanterns,
    onResetProps,
    onToggleBreath,
    onToggleHand,
    onStartAr,
    onSendBreeze,
    onWaterGarden,
    onToggleRain,
    onTogglePhotoMode,
    onSavePhoto,
    onResetView,
    onSkipIntro,
    onReplayIntro,
  }) {
    const [mobilePanel, setMobilePanel] = React.useState<'tools' | 'experience' | null>(null);
    const [confirmClearPlanted, setConfirmClearPlanted] = React.useState(false);
    const [confirmClearLanterns, setConfirmClearLanterns] = React.useState(false);

    React.useEffect(() => {
      if (toolMode !== 'plant' || plantedCount === 0) setConfirmClearPlanted(false);
      if (toolMode !== 'lanterns' || lanternCount === 0) setConfirmClearLanterns(false);
    }, [toolMode, plantedCount, lanternCount]);

    const activePreset = TIME_PRESETS.find((p) => p.id === preset) ?? TIME_PRESETS[1];
    const showChrome = !introPlaying || introUiRevealed;

    return (
      <div
        className={`ui-layer${ready ? ' is-ready' : ''}${photoMode ? ' is-photo-mode' : ''}${
          showChrome ? ' is-chrome-visible' : ' is-chrome-hidden'
        }`}
        aria-hidden={!ready}
      >
        {introPlaying && (
          <div className="intro-skip-wrap">
            <button
              type="button"
              className="ctrl-btn"
              onClick={onSkipIntro}
              aria-label="Skip cinematic intro"
            >
              Skip intro
            </button>
          </div>
        )}

        {!photoMode && showChrome && (
          <>
            <header className="ui-header">
              <span className="wordmark">{SITE_NAME}</span>
              <span className="clock" aria-label={`Garden time ${activePreset.clock}`}>
                {activePreset.clock}
              </span>
            </header>

            <section className="ui-intro" aria-hidden="true">
              <p className={`hint${hintVisible ? '' : ' hint-gone'}`}>
                Drag to orbit · WASD or double-click to roam · Swipe grass for breeze · Tap lilies or pet the cat
              </p>
            </section>
          </>
        )}

        {discoveryText && !photoMode && (
          <div className="discovery-whisper" role="status" aria-live="polite">
            {discoveryText}
          </div>
        )}

        {photoMode ? (
          <div className="photo-bar">
            <button
              type="button"
              className="ctrl-btn"
              onClick={onSavePhoto}
              aria-label="Save a PNG photo of the garden"
            >
              Save photo
            </button>
            <button
              type="button"
              className="ctrl-btn"
              onClick={onTogglePhotoMode}
              aria-label="Exit photo mode"
            >
              Exit photo mode
            </button>
          </div>
        ) : showChrome ? (
          <footer className="ui-footer">
            <div className="mobile-dock-tabs">
              <button type="button" className={`ctrl-btn${mobilePanel === 'tools' ? ' is-active' : ''}`} aria-expanded={mobilePanel === 'tools'} aria-controls="garden-tools" onClick={() => setMobilePanel(mobilePanel === 'tools' ? null : 'tools')}>Garden tools</button>
              <button type="button" className={`ctrl-btn${mobilePanel === 'experience' ? ' is-active' : ''}`} aria-expanded={mobilePanel === 'experience'} aria-controls="garden-experience" onClick={() => setMobilePanel(mobilePanel === 'experience' ? null : 'experience')}>Explore</button>
            </div>
            <div id="garden-tools" className={`dock-group mobile-panel${mobilePanel === 'tools' ? ' is-open' : ''}`} role="group" aria-label="Garden tools">
              <button
                type="button"
                className={`ctrl-btn${toolMode === 'plant' ? ' is-active' : ''}`}
                onClick={() => onToggleTool(toolMode === 'plant' ? 'none' : 'plant')}
                aria-pressed={toolMode === 'plant'}
                aria-label={toolMode === 'plant' ? 'Exit Plant lilies tool' : 'Activate Plant lilies tool'}
              >
                Plant
              </button>
              {toolMode === 'plant' && plantedCount > 0 && (
                <button
                  type="button"
                  className={`ctrl-btn${confirmClearPlanted ? ' is-active' : ''}`}
                  onClick={() => {
                    if (!confirmClearPlanted) {
                      setConfirmClearPlanted(true);
                    } else {
                      setConfirmClearPlanted(false);
                      onClearPlanted();
                    }
                  }}
                  aria-label={confirmClearPlanted ? 'Confirm clearing all planted lilies' : 'Clear planted lilies'}
                >
                  {confirmClearPlanted ? 'Confirm clear?' : `Clear planted (${plantedCount})`}
                </button>
              )}
              <button
                type="button"
                className={`ctrl-btn${toolMode === 'lanterns' ? ' is-active' : ''}`}
                onClick={() => onToggleTool(toolMode === 'lanterns' ? 'none' : 'lanterns')}
                aria-pressed={toolMode === 'lanterns'}
                aria-label={toolMode === 'lanterns' ? 'Exit Lanterns tool' : 'Activate Lanterns tool'}
              >
                Lanterns
              </button>
              {toolMode === 'lanterns' && lanternCount > 0 && (
                <button
                  type="button"
                  className={`ctrl-btn${confirmClearLanterns ? ' is-active' : ''}`}
                  onClick={() => {
                    if (!confirmClearLanterns) {
                      setConfirmClearLanterns(true);
                    } else {
                      setConfirmClearLanterns(false);
                      onClearLanterns();
                    }
                  }}
                  aria-label={confirmClearLanterns ? 'Confirm clearing all placed lanterns' : 'Clear placed lanterns'}
                >
                  {confirmClearLanterns ? 'Confirm clear?' : `Clear lanterns (${lanternCount})`}
                </button>
              )}
              <button
                type="button"
                className="ctrl-btn"
                onClick={onSendBreeze}
                aria-label="Send a breeze through the garden"
              >
                Breeze
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={onWaterGarden}
                aria-label="Water the lilies and soil"
              >
                Water
              </button>
              <button
                type="button"
                className={`ctrl-btn${rainEnabled ? ' is-active' : ''}`}
                onClick={onToggleRain}
                aria-pressed={rainEnabled}
                aria-label={rainEnabled ? 'Turn off gentle rain' : 'Turn on gentle rain'}
              >
                Rain
              </button>
              <button
                type="button"
                className={`ctrl-btn${toyMode === 'ball' ? ' is-active' : ''}`}
                onClick={() => onToggleToy(toyMode === 'ball' ? 'none' : 'ball')}
                aria-pressed={toyMode === 'ball'}
                aria-label={toyMode === 'ball' ? 'Put away yarn ball' : 'Play with yarn ball for the cat'}
              >
                Ball
              </button>
              <button
                type="button"
                className={`ctrl-btn${toyMode === 'feather' ? ' is-active' : ''}`}
                onClick={() => onToggleToy(toyMode === 'feather' ? 'none' : 'feather')}
                aria-pressed={toyMode === 'feather'}
                aria-label={
                  toyMode === 'feather' ? 'Put away feather wand' : 'Wave feather wand for the cat'
                }
              >
                Feather
              </button>
              {anyPropsTipped && (
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={onResetProps}
                  aria-label="Set tipped garden props upright"
                >
                  Set upright
                </button>
              )}
            </div>

            <div className="time-segmented" role="radiogroup" aria-label="Time of day">
              {TIME_PRESETS.map((item) => {
                const selected = item.id === preset;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${item.label} lighting (${item.clock})`}
                    className={`seg-btn${selected ? ' is-active' : ''}`}
                    onClick={() => onPresetChange(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div id="garden-experience" className={`dock-group mobile-panel${mobilePanel === 'experience' ? ' is-open' : ''}`} role="group" aria-label="Garden experience">
              <button type="button" className={`ctrl-btn${soundEnabled ? ' is-active' : ''}`} aria-pressed={soundEnabled} onClick={onToggleSound}>
                {soundEnabled ? 'Sound on' : 'Sound off'}
              </button>
              {breathSupported && (
                <button
                  type="button"
                  className={`ctrl-btn${breathEnabled ? ' is-active' : ''}`}
                  onClick={onToggleBreath}
                  aria-pressed={breathEnabled}
                  aria-label={breathEnabled ? 'Stop microphone breath wind' : 'Blow wind with microphone'}
                >
                  Blow wind
                </button>
              )}
              {handSupported && (
                <button
                  type="button"
                  className={`ctrl-btn${handEnabled ? ' is-active' : ''}`}
                  onClick={onToggleHand}
                  aria-pressed={handEnabled}
                  aria-label={handEnabled ? 'Stop camera hand tracking' : 'Reach in with hand tracking'}
                >
                  Reach in
                </button>
              )}
              {arSupported && (
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={onStartAr}
                  aria-label="View miniature garden on your table in AR"
                >
                  View on my table
                </button>
              )}
              {roamed && (
                <button
                  type="button"
                  className="ctrl-btn"
                  onClick={onResetView}
                  aria-label="Return camera to centerpiece garden view"
                >
                  Home
                </button>
              )}
              <button
                type="button"
                className="ctrl-btn"
                onClick={onReplayIntro}
                aria-label="Replay the cinematic garden intro"
              >
                Replay intro
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={onTogglePhotoMode}
                aria-label="Enter photo mode"
              >
                Photo
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={onSavePhoto}
                aria-label="Save a PNG photo of the current view"
              >
                Save
              </button>
            </div>
          </footer>
        ) : null}
      </div>
    );
  }
);

export default GardenOverlay;
