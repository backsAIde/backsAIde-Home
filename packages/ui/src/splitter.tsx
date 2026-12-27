import { useRef } from 'preact/hooks';

interface Props {
  label: string;
  /** Stands between left and right instead of above and below. */
  upright?: boolean;
  /** Share of the first part in percent, and the one a double click brings back. */
  value: number;
  usual: number;
  set: (v: number) => void;
}

const within = (v: number): number => Math.min(90, Math.max(10, v));

/** A line between two parts that can be drawn with mouse, finger, pen or arrow keys. Its parent holds the share as `--split`. */
export function Splitter({ label, upright = false, value, usual, set }: Props) {
  const drag = useRef<number | null>(null);
  const move = (e: PointerEvent): void => {
    const box = (e.currentTarget as HTMLElement).parentElement;
    if (drag.current === null || !box) return;
    const b = box.getBoundingClientRect();
    drag.current = within(((upright ? e.clientX - b.left : e.clientY - b.top) / (upright ? b.width : b.height)) * 100);
    // Only the style while drawing: nothing is computed anew or saved before the end.
    box.style.setProperty('--split', String(drag.current));
  };
  const end = (): void => {
    const v = drag.current;
    drag.current = null;
    if (v !== null && Math.abs(v - value) > 0.2) set(v);
  };
  const key = (e: KeyboardEvent): void => {
    const by = { [upright ? 'ArrowLeft' : 'ArrowUp']: -4, [upright ? 'ArrowRight' : 'ArrowDown']: 4 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    set(within(value + by));
  };
  return (
    <div
      class={upright ? 'split up' : 'split'} role="separator" tabIndex={0} aria-label={label} aria-orientation={upright ? 'vertical' : 'horizontal'} aria-valuemin={10} aria-valuemax={90} aria-valuenow={Math.round(value)}
      title="Ziehen ändert die Größe. Doppelklick stellt sie zurück."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = value;
      }}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDblClick={() => set(usual)} onKeyDown={key}
    />
  );
}
