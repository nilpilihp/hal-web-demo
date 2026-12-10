import type { InferenceResult, PoseGap } from '../types';

export const WRIST_COLORS = { left: '#80baff', right: '#5ce0ad' };
export type WristSide = keyof typeof WRIST_COLORS;

interface HandMotion {
  side: WristSide;
  height: Float64Array;
  speed: Float64Array;
  quality: Uint8Array;
  wristX: Float64Array;
  wristY: Float64Array;
  wristQuality: Uint8Array;
}

export interface WristMotion {
  fps: number;
  duration: number;
  frames: number[];
  hands: HandMotion[];
  gaps: [startSeconds: number, endSeconds: number][];
}

const isPositive = (value?: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

function firstFrameAtOrAfter(frames: number[], target: number) {
  let start = 0;
  let stop = frames.length;
  while (start < stop) {
    const mid = Math.floor((start + stop) / 2);
    if (frames[mid] < target) start = mid + 1;
    else stop = mid;
  }
  return start;
}

function frameQuality(frames: number[], gaps: PoseGap[]) {
  const quality = new Uint8Array(frames.length).fill(2);
  // Held ranges take priority if the source contains overlapping flags.
  for (const state of [1, 0]) {
    for (const [start, end, flag] of gaps) {
      if (flag === state && Number.isFinite(start) && Number.isFinite(end) && start < end) {
        quality.fill(state, firstFrameAtOrAfter(frames, start), firstFrameAtOrAfter(frames, end));
      }
    }
  }
  return quality;
}

function smooth(values: Float64Array, frames: number[], radius: number) {
  const output = new Float64Array(values.length).fill(NaN);
  const sums = new Float64Array(values.length + 1);
  let start = 0;
  while (start < values.length) {
    if (!Number.isFinite(values[start])) {
      start++;
      continue;
    }
    let end = start + 1;
    sums[start] = 0;
    sums[end] = values[start];
    while (end < values.length && frames[end] === frames[end - 1] + 1 && Number.isFinite(values[end])) {
      sums[end + 1] = sums[end] + values[end];
      end++;
    }
    for (let i = start; i < end; i++) {
      const lo = Math.max(start, i - radius);
      const hi = Math.min(end, i + radius + 1);
      output[i] = (sums[hi] - sums[lo]) / (hi - lo);
    }
    start = end;
  }
  return output;
}

export function getWristMotion(result: InferenceResult | null): WristMotion | null {
  if (!result?.version?.startsWith('0.7.')) return null;

  const subject = result.subjects?.[0];
  const metadata = result.video_metadata;
  const fps = metadata?.fps;
  const keys = subject?.pose_keys;
  const pose = subject?.pose_df;
  if (!isPositive(fps) || !keys?.length || !pose) return null;

  const frames = Object.keys(pose).filter(key => /^(0|[1-9]\d*)$/.test(key))
    .map(Number).filter(Number.isSafeInteger).sort((a, b) => a - b);
  if (!frames.length) return null;

  const coordinates = (index: number) => Float64Array.from(frames, frame => {
    const value = pose[frame]?.[index];
    return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
  });

  const hands: HandMotion[] = [];
  for (const side of ['left', 'right'] as const) {
    const wrist = `${side}_wrist`;
    const shoulder = `${side}_shoulder`;
    const [wx, wy, sx, sy] = [`X_${wrist}`, `Y_${wrist}`, `X_${shoulder}`, `Y_${shoulder}`]
      .map(key => keys.indexOf(key));
    if ([wx, wy, sx, sy].some(index => index < 0)) continue;

    const wristX = coordinates(wx);
    const wristY = coordinates(wy);
    const shoulderX = coordinates(sx);
    const shoulderY = coordinates(sy);
    const wristQuality = frameQuality(frames, subject.pose_gaps?.[wrist] ?? []);
    const shoulderQuality = frameQuality(frames, subject.pose_gaps?.[shoulder] ?? []);
    const quality = new Uint8Array(frames.length);
    const x = new Float64Array(frames.length).fill(NaN);
    const y = new Float64Array(frames.length).fill(NaN);

    for (let i = 0; i < frames.length; i++) {
      if (!Number.isFinite(wristX[i]) || !Number.isFinite(wristY[i])) wristQuality[i] = 0;
      if (!Number.isFinite(shoulderX[i]) || !Number.isFinite(shoulderY[i])) shoulderQuality[i] = 0;
      quality[i] = Math.min(wristQuality[i], shoulderQuality[i]);
      if (quality[i] > 0) {
        x[i] = wristX[i] - shoulderX[i];
        y[i] = shoulderY[i] - wristY[i]; // Positive height is upward in the image.
      }
    }
    if (!quality.some(flag => flag > 0)) continue;

    const smoothX = smooth(x, frames, Math.round(fps * 0.065));
    const smoothY = smooth(y, frames, Math.round(fps * 0.065));
    const speedSquared = new Float64Array(frames.length).fill(NaN);
    for (let i = 1; i < frames.length; i++) {
      if (frames[i] === frames[i - 1] + 1) {
        const dx = (smoothX[i] - smoothX[i - 1]) * fps;
        const dy = (smoothY[i] - smoothY[i - 1]) * fps;
        speedSquared[i] = dx * dx + dy * dy;
      }
    }
    const speed = smooth(speedSquared, frames, Math.floor(fps * 0.15)).map(Math.sqrt);
    hands.push({ side, height: y, speed, quality, wristX, wristY, wristQuality });
  }
  if (!hands.length) return null;

  const sourceDuration = result.performance?.source_duration_seconds;
  const lastEnd = (frames[frames.length - 1] + 1) / fps;
  const reported = isPositive(sourceDuration) ? sourceDuration : (metadata?.total_frames ?? 0) / fps;
  const duration = isPositive(reported) ? Math.max(lastEnd, reported) : lastEnd;

  const gaps: WristMotion['gaps'] = [];
  const addGap = (start: number, end: number) => {
    if (start >= end) return;
    const last = gaps[gaps.length - 1];
    if (last && start <= last[1]) last[1] = end;
    else gaps.push([start, end]);
  };
  let nextFrame = 0;
  frames.forEach((frame, index) => {
    addGap(nextFrame / fps, frame / fps);
    nextFrame = frame + 1;
    if (hands.some(hand => hand.quality[index] === 0)) addGap(frame / fps, nextFrame / fps);
  });

  if (duration - lastEnd > 0.5 / fps) addGap(lastEnd, duration);

  return { fps, duration, frames, hands, gaps };
}

export function drawWristTrails(
  context: CanvasRenderingContext2D,
  motion: WristMotion,
  frame: number,
  scaleX: number,
  scaleY: number,
) {
  const last = firstFrameAtOrAfter(motion.frames, frame);
  if (motion.frames[last] !== frame) return;

  const window = Math.max(1, Math.round(0.8 * motion.fps));
  const first = firstFrameAtOrAfter(motion.frames, frame - window);
  context.save();
  context.lineWidth = 2;
  context.lineCap = 'round';
  for (const hand of motion.hands) {
    context.strokeStyle = WRIST_COLORS[hand.side];
    for (let i = first + 1; i <= last; i++) {
      if (!hand.wristQuality[i - 1] || !hand.wristQuality[i] || motion.frames[i] !== motion.frames[i - 1] + 1) continue;
      context.globalAlpha = 0.75 * (1 - (frame - motion.frames[i]) / window);
      context.beginPath();
      context.moveTo(hand.wristX[i - 1] * scaleX, hand.wristY[i - 1] * scaleY);
      context.lineTo(hand.wristX[i] * scaleX, hand.wristY[i] * scaleY);
      context.stroke();
    }
  }
  context.restore();
}
