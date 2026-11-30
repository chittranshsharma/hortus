import { useEffect, useRef } from 'react';
import { clamp, type Gust } from './garden';

type Props = { paused: boolean; dusk: number; gusts: React.RefObject<Gust[]> };
export function GardenCanvas({ paused, dusk, gusts }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext('2d', { alpha: true });
    if (!context) return;
    let frame = 0;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let clock = 0;
    let last = 0;
    const blades = Array.from({ length: 145 }, (_, index) => ({
      x: ((index * 73.137) % 1000) / 1000,
      y: .69 + ((index * 31.71) % 290) / 1000,
      length: .035 + ((index * 17.19) % 54) / 1000,
      phase: index * 1.73,
      width: 1 + (index % 3) * .45,
    }));
    const motes = Array.from({ length: 27 }, (_, index) => ({
      x: ((index * 93.71) % 1000) / 1000,
      y: .21 + ((index * 37.91) % 640) / 1000,
      phase: index * 2.31,
      size: index % 5 === 0 ? 2 : 1.1,
    }));
    const resize = () => {
      const rect = element.getBoundingClientRect();
      width = rect.width; height = rect.height;
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const draw = (now: number) => {
      if (!paused) clock += Math.min((now - (last || now)) / 1000, .05);
      last = now;
      context.clearRect(0, 0, width, height);
      if (!paused) gusts.current = gusts.current.filter(g => now - g.born < 2300);
      for (const blade of blades) {
        const x = blade.x * width;
        const y = blade.y * height;
        const breeze = paused ? 0 : Math.sin(clock * 1.5 + blade.phase) * 3;
        const push = gusts.current.reduce((sum, gust) => {
          const distance = Math.abs(x - gust.x) / Math.max(width, 1);
          const age = (now - gust.born) / 2300;
          return sum + gust.strength * Math.max(0, 1 - distance * 3) * (1 - age) * 38;
        }, 0);
        context.beginPath();
        context.moveTo(x, y);
        context.quadraticCurveTo(x + (breeze + push) * .45, y - blade.length * height * .65, x + breeze + push, y - blade.length * height);
        context.strokeStyle = `rgba(${dusk > .55 ? '191,176,107' : '166,190,106'},${.16 + (blade.y - .69) * .44})`;
        context.lineWidth = blade.width;
        context.stroke();
      }
      for (const mote of motes) {
        const x = mote.x * width + (paused ? 0 : Math.sin(clock * .45 + mote.phase) * 12);
        const y = mote.y * height + (paused ? 0 : Math.sin(clock * .67 + mote.phase) * 9);
        const glow = clamp(.12 + dusk * .55 + (paused ? .1 : Math.sin(clock * 1.5 + mote.phase) * .14), .04, .82);
        context.beginPath(); context.arc(x, y, mote.size * (1 + dusk * .3), 0, Math.PI * 2);
        context.fillStyle = `rgba(255,221,137,${glow})`;
        context.fill();
      }
      if (!paused) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [paused, dusk, gusts]);
  return <canvas ref={canvas} className="garden-canvas" aria-hidden="true" />;
}
