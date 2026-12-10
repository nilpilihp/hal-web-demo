import { useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, RefObject } from 'react';
import { useVideoPlayback } from '../hooks/useVideoPlayback';
import { WRIST_COLORS } from '../services/wristMotion';
import type { WristMotion } from '../services/wristMotion';

const ticks = [0, 0.25, 0.5, 0.75, 1];

type Signal = 'height' | 'speed';

interface PanelProps {
  motion: WristMotion;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string | null;
}

interface ChartProps {
  motion: WristMotion;
  signal: Signal;
  title: string;
  playhead: number | null;
  seekLimit: number;
  onSeek: (seconds: number) => void;
}

function bounds(motion: WristMotion, signal: Signal) {
  let low = signal === 'speed' ? 0 : Infinity;
  let high = -Infinity;
  for (const hand of motion.hands) {
    for (const value of hand[signal]) {
      if (!Number.isFinite(value)) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  if (!Number.isFinite(high)) return null;
  const margin = Math.max(1, (high - low) * 0.06);
  return [signal === 'speed' ? 0 : Math.floor(low - margin), Math.ceil(high + margin)] as const;
}

function MotionChart({ motion, signal, title, playhead, seekLimit, onSeek }: ChartProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const range = useMemo(() => bounds(motion, signal), [motion, signal]);
  const canSeek = seekLimit > 0;
  const keyboardControl = canSeek && signal === 'height';
  const percent = (seconds: number) => `${100 * Math.min(1, Math.max(0, seconds / motion.duration))}%`;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !range) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

      const [low, high] = range;
      const x = (frame: number) => width * (frame / motion.fps) / motion.duration;
      const y = (value: number) => 5 + (height - 10) * (high - value) / (high - low);
      context.fillStyle = 'rgba(148, 163, 184, 0.14)';
      for (const [start, end] of motion.gaps) {
        context.fillRect(width * start / motion.duration, 0, width * (end - start) / motion.duration, height);
      }

      context.strokeStyle = '#333640';
      context.lineWidth = 1;
      context.beginPath();
      for (const tick of ticks.slice(1, -1)) {
        context.moveTo(width * tick, 0);
        context.lineTo(width * tick, height);
      }
      context.moveTo(0, height / 2);
      context.lineTo(width, height / 2);
      context.stroke();

      context.lineWidth = 1.45;
      context.lineJoin = 'round';
      context.lineCap = 'round';
      for (const hand of motion.hands) {
        const values = hand[signal];
        context.strokeStyle = WRIST_COLORS[hand.side];
        const solid = new Path2D();
        const dashed = new Path2D();
        let previousPath: Path2D | null = null;
        for (let i = 1; i < values.length; i++) {
          if (!Number.isFinite(values[i - 1]) || !Number.isFinite(values[i]) || motion.frames[i] !== motion.frames[i - 1] + 1) {
            previousPath = null;
            continue;
          }
          const path = hand.quality[i - 1] === 1 || hand.quality[i] === 1 ? dashed : solid;
          if (path !== previousPath) path.moveTo(x(motion.frames[i - 1]), y(values[i - 1]));
          path.lineTo(x(motion.frames[i]), y(values[i]));
          previousPath = path;
        }
        context.setLineDash([]);
        context.stroke(solid);
        context.setLineDash([4, 3]);
        context.globalAlpha = 0.72;
        context.stroke(dashed);
        context.globalAlpha = 1;

        context.fillStyle = WRIST_COLORS[hand.side];
        for (let i = 0; i < values.length; i++) {
          if (!Number.isFinite(values[i])) continue;
          const hasPrevious = i > 0 && Number.isFinite(values[i - 1]) && motion.frames[i] === motion.frames[i - 1] + 1;
          const hasNext = i + 1 < values.length && Number.isFinite(values[i + 1]) && motion.frames[i + 1] === motion.frames[i] + 1;
          if (!hasPrevious && !hasNext) {
            context.beginPath();
            context.arc(x(motion.frames[i]), y(values[i]), 2, 0, 2 * Math.PI);
            context.fill();
          }
        }
      }
    };

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [motion, range, signal]);

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width) onSeek(Math.min(seekLimit, motion.duration * (event.clientX - rect.left) / rect.width));
  };
  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = Math.max(0.1, 1 / motion.fps);
    const offsets: Record<string, number> = {
      ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step,
      PageDown: -0.1 * seekLimit, PageUp: 0.1 * seekLimit,
    };
    let time: number;
    if (event.key === 'Home') time = 0;
    else if (event.key === 'End') time = seekLimit;
    else if (Object.prototype.hasOwnProperty.call(offsets, event.key)) time = (playhead ?? 0) + offsets[event.key];
    else return;
    event.preventDefault();
    onSeek(Math.min(time, seekLimit));
  };

  return (
    <div className="space-y-1.5">
      <h3 className="text-sm font-medium text-zinc-300">{title}</h3>
      <div className={`relative h-28 overflow-hidden rounded-md bg-zinc-900 ring-1 ring-inset ring-zinc-800 ${canSeek ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300' : ''}`}
        onClick={canSeek ? handleClick : undefined}
        onKeyDown={keyboardControl ? handleKey : undefined}
        tabIndex={keyboardControl ? 0 : undefined}
        role={keyboardControl ? 'slider' : undefined}
        aria-label={keyboardControl ? 'Seek video by wrist motion' : undefined}
        aria-valuemin={keyboardControl ? 0 : undefined}
        aria-valuemax={keyboardControl ? seekLimit : undefined}
        aria-valuenow={keyboardControl ? Math.min(playhead ?? 0, seekLimit) : undefined}
        aria-valuetext={keyboardControl ? `${(playhead ?? 0).toFixed(2)} seconds` : undefined}
      >
        {range ? (
          <>
            <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none block h-full w-full" />
            <span aria-hidden="true" className="pointer-events-none absolute left-1 top-1 rounded bg-zinc-950/80 px-1 text-[10px] tabular-nums text-zinc-300">{range[1]}</span>
            <span aria-hidden="true" className="pointer-events-none absolute bottom-1 left-1 rounded bg-zinc-950/80 px-1 text-[10px] tabular-nums text-zinc-300">{range[0]}</span>
          </>
        ) : <p className="flex h-full items-center justify-center px-3 text-xs text-zinc-400">Speed requires consecutive pose frames.</p>}
        {playhead !== null && (
          <span aria-hidden="true" style={{ left: percent(playhead) }}
            className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-amber-300" />
        )}
      </div>
    </div>
  );
}

export default function WristMotionPanel({ motion, videoRef, videoUrl }: PanelProps) {
  const playback = useVideoPlayback(videoRef, videoUrl);
  const playhead = playback.canSeek ? Math.min(playback.time, motion.duration) : null;
  const seekLimit = Math.min(playback.duration, motion.duration);

  return (
    <section aria-labelledby="wrist-motion-heading" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="wrist-motion-heading" className="text-lg font-semibold text-white">Wrist motion</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-300">
          {motion.hands.map(hand => (
            <span key={hand.side} className="flex items-center gap-1.5">
              <span aria-hidden="true" style={{ backgroundColor: WRIST_COLORS[hand.side] }} className="h-0.5 w-4" />
              {hand.side === 'left' ? 'Left wrist' : 'Right wrist'}
            </span>
          ))}
          {playhead !== null && <span className="tabular-nums text-amber-300">{playhead.toFixed(2)} s</span>}
        </div>
      </div>

      <MotionChart motion={motion} signal="height" title="Wrist height relative to shoulder (px)"
        playhead={playhead} seekLimit={seekLimit} onSeek={playback.seek} />
      <MotionChart motion={motion} signal="speed" title="Motion envelope · 0.30 s RMS wrist speed (px/s)"
        playhead={playhead} seekLimit={seekLimit} onSeek={playback.seek} />
      <div className="relative h-5 text-xs tabular-nums text-zinc-400" aria-label="Time in seconds">
        {ticks.map(tick => (
          <span key={tick} style={{ left: `${tick * 100}%` }}
            className={`absolute whitespace-nowrap ${tick === 0 ? '' : tick === 1 ? '-translate-x-full' : '-translate-x-1/2'}`}>
            {Number((tick * motion.duration).toFixed(motion.duration < 4 ? 2 : 1))} s
          </span>
        ))}
      </div>
      <p className="text-xs text-zinc-400">
        {playback.canSeek ? 'Click either chart to seek. ' : ''}
        Dashed segments show flagged interpolation. Shaded bands mark held or missing pose.
      </p>
    </section>
  );
}
