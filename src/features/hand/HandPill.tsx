import React, { useEffect, useRef, useState } from 'react';
import type { SharedInputChannel } from '../../garden3d/InputIntents';
import {
  HandTrackingController,
  type HandStatusSnapshot,
} from './HandTrackingController';

interface HandPillProps {
  active: boolean;
  paused: boolean;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
  onDisable: (errMsg?: string) => void;
}

export const HandPill: React.FC<HandPillProps> = ({
  active,
  paused,
  inputChannelRef,
  onDisable,
}) => {
  const [status, setStatus] = useState<HandStatusSnapshot>({
    phase: 'starting',
    delegate: 'CPU',
    handDetected: false,
    gesture: 'none',
  });
  const [showPreview, setShowPreview] = useState(false);
  const ctrlRef = useRef<HandTrackingController | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!active || paused) return;

    const ctrl = new HandTrackingController(inputChannelRef.current, (next) => {
      setStatus(next);
      if (next.phase === 'error') {
        onDisable(next.errorMessage);
      }
    });
    ctrlRef.current = ctrl;
    void ctrl.start();

    return () => {
      ctrl.stop();
      ctrlRef.current = null;
    };
  }, [active, paused, inputChannelRef, onDisable]);

  useEffect(() => {
    if (showPreview && ctrlRef.current && previewVideoRef.current) {
      ctrlRef.current.attachPreviewElement(previewVideoRef.current);
    } else if (!showPreview && previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
  }, [showPreview, status.phase]);

  if (!active || paused) return null;

  let label = 'Preparing camera & hand model...';
  if (status.phase === 'tracking') {
    if (!status.handDetected) {
      label = 'Raise your hand into view';
    } else if (status.gesture === 'pinch') {
      label = 'Pinch recognized · activating what you touch';
    } else if (status.gesture === 'point') {
      label = 'Steady finger · perch butterfly or call cat';
    } else {
      label = 'Open hand · sweep wind or pet the cat';
    }
  }

  return (
    <div className="sensor-pill hand-pill" role="status" aria-live="polite">
      <div className="sensor-pill-head">
        <span
          className={`sensor-dot${status.handDetected ? ' is-live' : ''}`}
          aria-hidden="true"
        />
        <span>{label}</span>
      </div>

      {showPreview && (
        <video
          ref={previewVideoRef}
          className="hand-preview-video"
          muted
          playsInline
          autoPlay
        />
      )}

      <div className="hand-pill-footer">
        <span className="sensor-privacy">Processed on this device. Never recorded.</span>
        <button
          type="button"
          className="mini-link-btn"
          onClick={() => setShowPreview((p) => !p)}
          aria-pressed={showPreview}
        >
          {showPreview ? 'Hide preview' : 'Preview'}
        </button>
      </div>
    </div>
  );
};

export default HandPill;
