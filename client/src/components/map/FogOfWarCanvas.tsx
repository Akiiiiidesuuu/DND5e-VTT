import React, { memo, useEffect, useRef } from 'react';
import type { MemberRole } from '@dnd-vtt/shared';

interface FogOfWarCanvasProps {
  width: number;
  height: number;
  gridSize: number;
  revealedCells: string[];
  role: MemberRole;
}

/**
 * Hardware-accelerated HTML5 <canvas> Fog of War renderer.
 * Only redraws when revealedCells, gridSize, or role changes — zero DOM diffing on pan/zoom/token drag!
 */
export const FogOfWarCanvas: React.FC<FogOfWarCanvasProps> = memo(
  ({ width, height, gridSize, revealedCells, role }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = role === 'DM' ? 'rgba(4, 6, 12, 0.56)' : 'rgba(4, 6, 12, 0.98)';
      ctx.fillRect(0, 0, width, height);

      if (revealedCells.length > 0) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000000';
        for (let i = 0; i < revealedCells.length; i++) {
          const parts = revealedCells[i].split(',');
          const gx = Number(parts[0]);
          const gy = Number(parts[1]);
          if (Number.isFinite(gx) && Number.isFinite(gy)) {
            ctx.fillRect(gx * gridSize, gy * gridSize, gridSize + 1, gridSize + 1);
          }
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }, [width, height, gridSize, revealedCells, role]);

    return (
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        className="pointer-events-none absolute inset-0 z-[26]"
      />
    );
  }
);

FogOfWarCanvas.displayName = 'FogOfWarCanvas';
