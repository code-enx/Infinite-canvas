import { useEffect, useRef } from 'react';
import type { Camera } from '../model/types';

interface Props {
  camera: Camera;
  width: number;
  height: number;
  grid: 'none' | 'dots' | 'lines';
  gridSize: number;
  dark: boolean;
}

/** Background grid drawn on a 2D canvas (cheap, independent of object count). */
export function GridLayer({ camera, width, height, grid, gridSize, dark }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.floor(width * dpr) || cv.height !== Math.floor(height * dpr)) {
      cv.width = Math.floor(width * dpr);
      cv.height = Math.floor(height * dpr);
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (grid === 'none') return;

    // Keep the on-screen spacing readable: double the step until it is >= 14 px.
    let step = gridSize;
    while (step * camera.zoom < 14) step *= 2;
    while (step * camera.zoom > 160) step /= 2;
    const screenStep = step * camera.zoom;
    const offX = ((camera.x % screenStep) + screenStep) % screenStep;
    const offY = ((camera.y % screenStep) + screenStep) % screenStep;

    ctx.fillStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)';
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
    ctx.lineWidth = 1;

    if (grid === 'dots') {
      const r = screenStep > 40 ? 1.5 : 1;
      ctx.beginPath();
      for (let x = offX; x < width; x += screenStep) {
        for (let y = offY; y < height; y += screenStep) {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    } else {
      ctx.beginPath();
      for (let x = offX; x < width; x += screenStep) {
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, height);
      }
      for (let y = offY; y < height; y += screenStep) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(width, Math.round(y) + 0.5);
      }
      ctx.stroke();
    }
  }, [camera, width, height, grid, gridSize, dark]);

  return <canvas ref={ref} className="grid-layer" style={{ width, height }} aria-hidden />;
}
