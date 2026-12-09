import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { VlmAnnotation } from '../types';

interface TimelineProps {
  annotation: VlmAnnotation;
  resultDuration?: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string | null;
}

interface Interval {
  start: number;
  end: number;
  label: string;
  onset?: string;
}

const ticks = [0, 0.25, 0.5, 0.75, 1];
const positiveDuration = (value?: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export default function Timeline({ annotation, resultDuration, videoRef, videoUrl }: TimelineProps) {
  const [playback, setPlayback] = useState({ duration: 0, time: 0 });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    const update = () => setPlayback(video.readyState >= 1 && positiveDuration(video.duration)
      ? { duration: video.duration, time: video.currentTime }
      : { duration: 0, time: 0 });
    const events = ['loadedmetadata', 'durationchange', 'timeupdate', 'seeking', 'emptied'];
    events.forEach(event => video.addEventListener(event, update));
    update();
    return () => events.forEach(event => video.removeEventListener(event, update));
  }, [videoRef, videoUrl]);

  const work: Interval[] = (annotation.work ?? []).map(([start, end]) => ({ start, end, label: 'Work' }));
  const elements: Interval[] = (annotation.elements ?? []).map(([start, end, label, onset]) => ({
    start, end, label, onset: onset?.replace(/_/g, ' '),
  }));
  const validInterval = ({ start, end }: Interval) => Number.isFinite(start) && Number.isFinite(end) && end > Math.max(start, 0);
  const lastEnd = [...work, ...elements].filter(validInterval).reduce((latest, interval) => Math.max(latest, interval.end), 0);
  const canSeek = Boolean(videoUrl) && positiveDuration(playback.duration);
  const duration = [annotation.duration_s, resultDuration, canSeek ? playback.duration : 0, lastEnd]
    .find(positiveDuration) ?? 0;
  const percent = (seconds: number) => `${Math.max(0, Math.min(1, seconds / duration)) * 100}%`;
  const seek = (seconds: number) => {
    if (!canSeek || !videoRef.current) return;
    videoRef.current.currentTime = Math.min(playback.duration, Math.max(0, seconds));
  };

  const lanes = [
    { name: 'Work', intervals: work, color: 'bg-emerald-400 text-emerald-950' },
    { name: 'Elements', intervals: elements, color: 'bg-sky-400 text-sky-950' },
  ].map(lane => ({ ...lane, intervals: lane.intervals.filter(interval => validInterval(interval) && interval.start < duration) }));

  return (
    <section aria-labelledby="event-timeline-heading" className="min-w-0 space-y-4">
      <h2 id="event-timeline-heading" className="text-lg font-semibold text-white">Work and Elements Timeline</h2>
      {duration > 0 ? (
        <div className="space-y-3">
          {lanes.map(lane => (
            <div key={lane.name}>
              <h3 className="mb-1 text-sm font-medium text-zinc-200">{lane.name}</h3>
              <div className="relative isolate h-10 rounded-md bg-zinc-900 ring-1 ring-inset ring-zinc-800">
                {ticks.map(tick => (
                  <span key={tick} aria-hidden="true" style={{ left: `${tick * 100}%` }}
                    className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-zinc-700/70" />
                ))}
                {lane.intervals.map(({ start, end, label, onset }, index) => {
                  const detail = `${label}, ${start.toFixed(2)} to ${end.toFixed(2)} seconds${onset ? `, ${onset}` : ''}`;
                  const style = {
                    left: percent(start),
                    width: percent(Math.min(end, duration) - Math.max(0, start)),
                  };
                  const classes = `absolute inset-y-1 block overflow-hidden whitespace-nowrap rounded-sm ring-1 ring-inset ring-black/20 text-left text-xs font-semibold leading-7 ${lane.color}`;
                  return canSeek ? (
                    <button key={index} type="button" title={detail} aria-label={detail}
                      className={`${classes} hover:brightness-110 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white`}
                      style={style} onClick={() => seek(start)}>
                      <span className="px-1">{label}</span>
                    </button>
                  ) : (
                    <span key={index} title={detail} style={style} className={classes}><span className="px-1">{label}</span></span>
                  );
                })}
                {lane.intervals.length === 0 && (
                  <span className="relative flex h-full items-center justify-center text-xs text-zinc-400">No intervals</span>
                )}
                {canSeek && (
                  <span aria-hidden="true" style={{ left: percent(playback.time) }}
                    className="pointer-events-none absolute -inset-y-0.5 z-10 w-0.5 -translate-x-1/2 bg-white" />
                )}
              </div>
            </div>
          ))}
          <div className="relative h-5 text-xs tabular-nums text-zinc-400" aria-label="Time in seconds">
            {ticks.map(tick => (
              <span key={tick} style={{ left: `${tick * 100}%` }}
                className={`absolute whitespace-nowrap ${tick === 0 ? '' : tick === 1 ? '-translate-x-full' : '-translate-x-1/2'}`}>
                {Number((tick * duration).toFixed(duration < 4 ? 2 : 1))} s
              </span>
            ))}
          </div>
        </div>
      ) : <p className="text-sm text-zinc-400">No timeline duration or intervals reported.</p>}

      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {typeof annotation.frequency_hz === 'number' && (
          <div><dt className="text-zinc-400">Frequency</dt><dd>{annotation.frequency_hz.toFixed(2)} Hz</dd></div>
        )}
        {typeof annotation.duty_fraction === 'number' && (
          <div><dt className="text-zinc-400">Duty cycle</dt><dd>{(annotation.duty_fraction * 100).toFixed(1)}%</dd></div>
        )}
        {typeof annotation.action_starts === 'number' && (
          <div><dt className="text-zinc-400">Action starts</dt><dd>{annotation.action_starts}</dd></div>
        )}
      </dl>
      {lanes.some(lane => lane.intervals.length > 0) && (
        <details className="text-sm text-zinc-300">
          <summary className="cursor-pointer text-zinc-200">Interval details</summary>
          <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-zinc-400">
            {lanes.flatMap(lane => lane.intervals.map(({ start, end, label, onset }, index) => (
              <li key={`${lane.name}-${index}`}>
                {canSeek ? (
                  <button type="button" onClick={() => seek(start)} className="text-left hover:underline focus-visible:underline">
                    {label} · {start.toFixed(2)}–{end.toFixed(2)} s{onset ? ` · ${onset}` : ''}
                  </button>
                ) : <>{label} · {start.toFixed(2)}–{end.toFixed(2)} s{onset ? ` · ${onset}` : ''}</>}
              </li>
            )))}
          </ul>
        </details>
      )}
      {annotation.notes && <p className="whitespace-pre-line text-sm text-zinc-300">{annotation.notes}</p>}
    </section>
  );
}
