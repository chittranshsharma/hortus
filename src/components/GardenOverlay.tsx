import React from 'react';
import {
  SITE_HEADLINE_EM,
  SITE_HEADLINE_TOP,
  SITE_NAME,
  TIME_PRESETS,
  type TimePresetId,
} from '../config';
import type { ToyMode } from '../garden3d/types';

interface GardenOverlayProps {
  preset: TimePresetId;
  toyMode: ToyMode;
  paused: boolean;
  rainEnabled: boolean;
  photoMode: boolean;
  hintVisible: boolean;
  discoveryText: string | null;
  showNote: boolean;
  noteOpen: boolean;
  ready: boolean;
  onPresetChange: (nextPreset: TimePresetId) => void;
  onToggleToy: (nextToy: ToyMode) => void;
  onTogglePause: () => void;
  onSendBreeze: () => void;
  onWaterGarden: () => void;
  onToggleRain: () => void;
  onTogglePhotoMode: () => void;
  onSavePhoto: () => void;
  onOpenNote: () => void;
  onOpenCredits: () => void;
}

export const GardenOverlay: React.FC<GardenOverlayProps> = React.memo(
  function GardenOverlay({
    preset,
    toyMode,
    paused,
    rainEnabled,
    photoMode,
    hintVisible,
    discoveryText,
    showNote,
    noteOpen,
    ready,
    onPresetChange,
    onToggleToy,
    onTogglePause,
    onSendBreeze,
    onWaterGarden,
    onToggleRain,
    onTogglePhotoMode,
    onSavePhoto,
    onOpenNote,
    onOpenCredits,
  }) {
    const activePreset = TIME_PRESETS.find((p) => p.id === preset) ?? TIME_PRESETS[1];

    return (
      <div
        className={`ui-layer${ready ? ' is-ready' : ''}${photoMode ? ' is-photo-mode' : ''}`}
        aria-hidden={!ready}
      >
        {!photoMode && (
          <>
            <header className="ui-header">
              <span className="wordmark">{SITE_NAME}</span>
              <span className="clock" aria-label={`Garden time ${activePreset.clock}`}>
                {activePreset.clock}
              </span>
            </header>

            <section className="ui-intro" aria-hidden="true">
              <h1 className="headline">
                {SITE_HEADLINE_TOP}
                <br />
                <em>{SITE_HEADLINE_EM}</em>
              </h1>
              <p className={`hint${hintVisible ? '' : ' hint-gone'}`}>
                Drag to look · Swipe grass for breeze · Tap lilies to open or close · Toss a toy for the cat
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
        ) : (
          <footer className="ui-footer">
            <div className="dock-actions">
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

            <div className="dock-actions">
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
              <button
                type="button"
                className={`ctrl-btn${paused ? ' is-active' : ''}`}
                onClick={onTogglePause}
                aria-pressed={paused}
                aria-label={paused ? 'Resume motion' : 'Pause motion'}
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={onOpenCredits}
                aria-label="View asset credits and licenses"
              >
                Credits
              </button>
            </div>
          </footer>
        )}

        {showNote && !noteOpen && !photoMode && (
          <button
            type="button"
            className="folded-note"
            onClick={onOpenNote}
            aria-label="Open the hidden note tucked in the garden"
          >
            ✉
          </button>
        )}

        <div className="attribution">
          <a
            href="https://commons.wikimedia.org/wiki/File:Morpho_menelaus.png"
            target="_blank"
            rel="noreferrer"
          >
            Butterfly: Gregory Phillips · transparent edit by Lycaon · CC BY-SA 3.0
          </a>
        </div>
      </div>
    );
  }
);

export default GardenOverlay;
