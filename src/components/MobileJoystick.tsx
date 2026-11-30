import React, { useEffect, useRef, useState } from 'react';
import type { SharedInputChannel } from '../garden3d/InputIntents';

interface MobileJoystickProps {
  visible: boolean;
  inputChannelRef: React.MutableRefObject<SharedInputChannel>;
}

const MAX_RADIUS = 34;

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 820;
}

export const MobileJoystick: React.FC<MobileJoystickProps> = ({
  visible,
  inputChannelRef,
}) => {
  const [enabled, setEnabled] = useState<boolean>(isTouchDevice);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; pointerId: number; cx: number; cy: number }>({
    active: false,
    pointerId: -1,
    cx: 0,
    cy: 0,
  });

  useEffect(() => {
    const update = (): void => setEnabled(isTouchDevice());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    if (!visible || !enabled) {
      inputChannelRef.current.moveX = 0;
      inputChannelRef.current.moveY = 0;
      if (knobRef.current) {
        knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
    }
  }, [visible, enabled, inputChannelRef]);

  if (!visible || !enabled) return null;

  const updateVector = (clientX: number, clientY: number): void => {
    const dx = clientX - dragRef.current.cx;
    const dy = clientY - dragRef.current.cy;
    const dist = Math.hypot(dx, dy);
    const scale = dist > MAX_RADIUS ? MAX_RADIUS / dist : 1;
    const kx = dx * scale;
    const ky = dy * scale;

    if (knobRef.current) {
      knobRef.current.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;
    }
    inputChannelRef.current.moveX = kx / MAX_RADIUS;
    inputChannelRef.current.moveY = -ky / MAX_RADIUS;
  };

  const resetStick = (): void => {
    dragRef.current.active = false;
    dragRef.current.pointerId = -1;
    inputChannelRef.current.moveX = 0;
    inputChannelRef.current.moveY = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
  };

  return (
    <div
      className="mobile-joystick"
      role="group"
      aria-label="Roam joystick"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect = e.currentTarget.getBoundingClientRect();
        dragRef.current.active = true;
        dragRef.current.pointerId = e.pointerId;
        dragRef.current.cx = rect.left + rect.width * 0.5;
        dragRef.current.cy = rect.top + rect.height * 0.5;
        updateVector(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active || e.pointerId !== dragRef.current.pointerId) return;
        e.stopPropagation();
        updateVector(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== dragRef.current.pointerId) return;
        e.stopPropagation();
        resetStick();
      }}
      onPointerCancel={(e) => {
        if (e.pointerId !== dragRef.current.pointerId) return;
        resetStick();
      }}
    >
      <div className="mobile-joystick-ring" aria-hidden="true">
        <div ref={knobRef} className="mobile-joystick-knob" />
      </div>
    </div>
  );
};

export default MobileJoystick;
