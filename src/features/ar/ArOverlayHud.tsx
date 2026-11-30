import React from 'react';

interface ArOverlayHudProps {
  placed: boolean;
  surfaceFound: boolean;
  onRecenter: () => void;
  onExit: () => void;
}

export const ArOverlayHud: React.FC<ArOverlayHudProps> = ({
  placed,
  surfaceFound,
  onRecenter,
  onExit,
}) => (
  <div className="ar-hud" role="region" aria-label="Tabletop AR controls">
    <p className="ar-hud-tip">
      {placed
        ? 'Tap surface to move · Pinch to scale or turn · Tap Exit AR to return'
        : surfaceFound ? 'Surface found. Tap the ring or Place here.' : 'Move your phone slowly over a well-lit table until a ring appears.'}
    </p>
    <div className="ar-hud-actions">
      <button type="button" className="ctrl-btn" disabled={!surfaceFound} onClick={onRecenter}>
        {placed ? 'Re-center' : 'Place here'}
      </button>
      <button type="button" className="ctrl-btn is-active" onClick={onExit}>
        Exit AR
      </button>
    </div>
  </div>
);

export default ArOverlayHud;
