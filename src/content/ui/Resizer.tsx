import { useRef, useState } from 'preact/hooks';
import { TREE_WIDTH } from '../settings';

interface ResizerProps {
  width: number;
  onResize(width: number): void;
  onCommit(width: number): void;
}

export function clampWidth(width: number): number {
  return Math.round(Math.max(TREE_WIDTH.min, Math.min(TREE_WIDTH.max, width)));
}

export function Resizer({ width, onResize, onCommit }: ResizerProps) {
  const origin = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      class={`resizer${dragging ? ' dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the file tree"
      aria-valuemin={TREE_WIDTH.min}
      aria-valuemax={TREE_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        origin.current = { x: e.clientX, width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (origin.current) onResize(clampWidth(origin.current.width + e.clientX - origin.current.x));
      }}
      onPointerUp={(e) => {
        if (!origin.current) return;
        const next = clampWidth(origin.current.width + e.clientX - origin.current.x);
        origin.current = null;
        setDragging(false);
        onCommit(next);
      }}
      onPointerCancel={() => {
        origin.current = null;
        setDragging(false);
      }}
      onDblClick={() => onCommit(TREE_WIDTH.default)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === 'ArrowLeft') onCommit(clampWidth(width - step));
        else if (e.key === 'ArrowRight') onCommit(clampWidth(width + step));
        else return;
        e.preventDefault();
      }}
    />
  );
}
