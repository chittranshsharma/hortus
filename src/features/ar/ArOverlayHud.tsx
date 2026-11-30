import React from 'react';

interface ArOverlayHudProps {
  placed: boolean;
  onRecenter: () => void;
  onExit: () => void;
}

export const ArOverlayHud: React.FC<ArOverlayHudProps> = ({
  placed,
  onRecenter,
  onExit,
}) => (
  <div className="ar-hud" role="region" aria-label="Tabletop AR controls">
    <p className="ar-hud-tip">
      {placed
        ? 'Tap surface to move · Pinch to scale or turn · Tap Exit AR to return'
        : 'Scan a flat surface & tap your screen to place Hortus'}
    </p>
    <div className="ar-hud-actions">
      {placed && (
        <button type="button" className="ctrl-btn" onClick={onRecenter}>
          Re-center
        </button>
      )}
      <button type="button" className="ctrl-btn is-active" onClick={onExit}>
        Exit AR
      </button>
    </div>
  </div>
);

export default ArOverlayHud;
