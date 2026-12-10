import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useVideoPlayback } from '../hooks/useVideoPlayback';
import { drawPoseLinkage } from '../services/poseLinkage';
import type { PoseLinkage } from '../services/poseLinkage';
import { WRIST_COLORS } from '../services/wristMotion';

interface Props {
  linkage: PoseLinkage;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string | null;
}

export default function PoseLinkagePanel({ linkage, videoRef, videoUrl }: Props) {
  const playback = useVideoPlayback(videoRef, videoUrl);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const standaloneTime = useRef(linkage.startTime);
  const [time, setTime] = useState(linkage.startTime);
  const [playing, setPlaying] = useState(false);
  const [hasPose, setHasPose] = useState(true);
  const video = playback.canSeek ? videoRef.current : null;
  const isPlaying = video ? playback.playing : playing;
  const duration = video ? Math.min(playback.duration, linkage.duration) : linkage.duration;
  const playhead = Math.min(video ? playback.time : time, duration);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      setHasPose(drawPoseLinkage(canvas, linkage, video?.currentTime ?? standaloneTime.current));
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    video?.addEventListener('seeking', draw);
    video?.addEventListener('seeked', draw);
    video?.addEventListener('timeupdate', draw);
    draw();

    let animation = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      if (!video) {
        const elapsed = Math.max(0, now - previous) / 1000;
        standaloneTime.current = Math.min(linkage.duration, standaloneTime.current + elapsed);
        setTime(standaloneTime.current);
      }
      previous = now;
      draw();
      if (!video && standaloneTime.current >= linkage.duration) setPlaying(false);
      else if (!video || (!video.paused && !video.ended)) animation = requestAnimationFrame(tick);
    };
    if (isPlaying) animation = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animation);
      observer.disconnect();
      video?.removeEventListener('seeking', draw);
      video?.removeEventListener('seeked', draw);
      video?.removeEventListener('timeupdate', draw);
    };
  }, [isPlaying, linkage, video]);

  const seek = (seconds: number) => {
    if (video) {
      playback.seek(seconds);
      return;
    }
    standaloneTime.current = seconds;
    setTime(seconds);
    const canvas = canvasRef.current;
    if (canvas) setHasPose(drawPoseLinkage(canvas, linkage, seconds));
  };

  const togglePlayback = () => {
    if (video) {
      if (isPlaying) video.pause();
      else {
        if (video.ended) playback.seek(0);
        void video.play().catch(() => {});
      }
      return;
    }
    if (!isPlaying && standaloneTime.current >= duration) seek(linkage.startTime);
    setPlaying(!isPlaying);
  };

  return (
    <section aria-labelledby="pose-linkage-heading" className="min-w-0 space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="pose-linkage-heading" className="text-lg font-semibold text-white">Pose linkage</h2>
        <div className="flex gap-4 text-xs text-zinc-300">
          <span style={{ color: WRIST_COLORS.left }}>Left arm</span>
          <span style={{ color: WRIST_COLORS.right }}>Right arm</span>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <canvas ref={canvasRef} role="img" aria-label="Animated shoulder, elbow, and wrist linkages"
          className="block h-56 w-full sm:h-72" />
        {!hasPose && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-zinc-400">
          No pose at this time
        </div>}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={togglePlayback} aria-label={isPlaying ? 'Pause linkage' : 'Play linkage'}
          className="min-w-16 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm hover:bg-zinc-700">
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <input type="range" aria-label="Seek pose linkage" min={0} max={duration} step="any" value={playhead}
          onChange={event => seek(Number(event.target.value))} className="min-w-0 flex-1 accent-amber-300" />
        <span className="whitespace-nowrap text-xs tabular-nums text-zinc-300">
          {playhead.toFixed(2)} / {duration.toFixed(2)} s
        </span>
      </div>
    </section>
  );
}
