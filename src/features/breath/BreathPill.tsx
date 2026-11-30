import React, { useEffect, useState } from 'react';
import type { SharedInputChannel } from '../../garden3d/InputIntents';
import { BreathWindController, type BreathStatusSnapshot } from './BreathWindController';

interface BreathMeterPillProps {
  active: boolean;
  paused: boolean;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
  onDisable: (errorMsg?: string) => void;
}

export const BreathMeterPill: React.FC<BreathMeterPillProps> = ({
  active,
  paused,
  inputChannelRef,
  onDisable,
}) => {
  const [status, setStatus] = useState<BreathStatusSnapshot>({
    phase: 'calibrating',
    breathLevel: 0,
    humLevel: 0,
    calProgress: 0,
  });

  useEffect(() => {
    if (!active || paused) return;

    const ctrl = new BreathWindController(inputChannelRef.current, (next) => {
      setStatus(next);
      if (next.phase === 'error') {
        onDisable(next.errorMessage);
      }
    });

    void ctrl.start();

    return () => {
      ctrl.stop();
    };
  }, [active, paused, inputChannelRef, onDisable]);

  if (!active || paused) return null;

  return (
    <div className="sensor-pill breath-pill" role="status" aria-live="polite">
      <div className="sensor-pill-head">
        <span className="sensor-dot is-live" aria-hidden="true" />
        <span>
          {status.phase === 'calibrating'
            ? `Calibrating room noise (${Math.round(status.calProgress * 100)}%)`
            : 'Blow gently for wind · Hum to glow'}
        </span>
      </div>
      <div className="breath-bars" aria-hidden="true">
        <div className="breath-bar-row">
          <span className="breath-bar-label">Breath</span>
          <div className="breath-bar-track">
            <div
              className="breath-bar-fill is-wind"
              style={{ width: `${Math.round(status.breathLevel * 100)}%` }}
            />
          </div>
        </div>
        <div className="breath-bar-row">
          <span className="breath-bar-label">Hum</span>
          <div className="breath-bar-track">
            <div
              className="breath-bar-fill is-hum"
              style={{ width: `${Math.round(status.humLevel * 100)}%` }}
            />
          </div>
        </div>
      </div>
      <div className="sensor-privacy">Processed on this device. Never recorded.</div>
    </div>
  );
};

export default BreathMeterPill;
