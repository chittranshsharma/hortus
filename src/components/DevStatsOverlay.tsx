import React, { useEffect, useState } from 'react';
import type { DevStats } from '../garden3d/types';

interface DevStatsOverlayProps {
  statsRef: React.MutableRefObject<DevStats>;
  visible: boolean;
}

export const DevStatsOverlay: React.FC<DevStatsOverlayProps> = ({ statsRef, visible }) => {
  const [snapshot, setSnapshot] = useState<DevStats>(() => ({ ...statsRef.current }));

  useEffect(() => {
    if (!visible) return;
    setSnapshot({ ...statsRef.current });
    const id = window.setInterval(() => {
      setSnapshot({ ...statsRef.current });
    }, 350);
    return () => clearInterval(id);
  }, [visible, statsRef]);

  if (!visible) return null;

  return (
    <aside className="dev-stats" aria-label="Developer performance statistics">
      <span>{Math.round(snapshot.fps)} fps</span>
      <span>{snapshot.frameMs.toFixed(1)} ms</span>
      <span>{snapshot.calls} calls</span>
      <span>{snapshot.triangles.toLocaleString()} tris</span>
      <span>tier: {snapshot.tier}</span>
      <span>backend: {snapshot.renderer}</span>
    </aside>
  );
};

export default DevStatsOverlay;
