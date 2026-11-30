import React from 'react';
import { SITE_NAME } from '../config';

interface LoadingScreenProps {
  /** Loading completion fraction in [0..1] */
  progress: number;
  /** Whether the loading curtain is still visible */
  visible: boolean;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, visible }) => {
  const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));

  return (
    <div
      className={`loading-screen${visible ? '' : ' is-hidden'}`}
      aria-live="polite"
      aria-hidden={!visible}
      aria-label={`Loading ${SITE_NAME}, ${pct}%`}
    >
      <div className="loading-wordmark">{SITE_NAME}</div>
      <div className="loading-bar-wrap">
        <div className="loading-bar" style={{ width: `${pct}%` }} />
      </div>
      <div className="loading-label">{pct}%</div>
    </div>
  );
};

export default LoadingScreen;
