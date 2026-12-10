import type { InferenceResult } from '../types';
import { WRIST_COLORS } from './wristMotion';

const JOINTS = ['left_shoulder', 'left_elbow', 'left_wrist', 'right_shoulder', 'right_elbow', 'right_wrist'];
type Point = [x: number, y: number];
type Pose = (Point | null)[];

export interface PoseLinkage {
  duration: number;
  fps: number;
  startTime: number;
  lastFrame: number;
  poses: Map<number, Pose>;
  bounds: [minX: number, minY: number, maxX: number, maxY: number];
}

function isPositive(value?: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function extent(values: number[]) {
  values.sort((a, b) => a - b);
  const last = values.length - 1;
  return [values[Math.floor(last * 0.005)], values[Math.ceil(last * 0.995)]];
}

export function getPoseLinkage(result: InferenceResult | null): PoseLinkage | null {
  if (!result?.version?.startsWith('0.7.') || result.status === 'error') return null;

  const subject = result.subjects?.[0];
  const keys = subject?.pose_keys;
  const rows = subject?.pose_df;
  const metadata = result.video_metadata;
  const fps = metadata?.fps;
  if (!isPositive(fps) || !keys?.length || !rows) return null;

  const frames = Object.keys(rows).filter(key => /^(0|[1-9]\d*)$/.test(key) && Array.isArray(rows[key]))
    .map(Number).filter(Number.isSafeInteger).sort((a, b) => a - b);
  const poses = new Map<number, Pose>();
  const xs: number[] = [];
  const ys: number[] = [];
  const joints = JOINTS.map(name => {
    const held = (subject.pose_gaps?.[name] ?? [])
      .filter(([start, end, flag]) => flag === 0 && Number.isFinite(start) && Number.isFinite(end) && start < end)
      .sort(([a], [b]) => a - b);
    const xIndex = keys.indexOf(`X_${name}`);
    const yIndex = keys.indexOf(`Y_${name}`);
    let nextGap = 0;
    return (frame: number): Point | null => {
      while (held[nextGap]?.[1] <= frame) nextGap++;
      if (held[nextGap]?.[0] <= frame) return null;
      const x = rows[frame][xIndex];
      const y = rows[frame][yIndex];
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
        return null;
      }
      xs.push(x);
      ys.push(y);
      return [x, y];
    };
  });

  let firstFrame: number | undefined;
  for (const frame of frames) {
    const pose = joints.map(read => read(frame));
    if (pose.some(Boolean)) {
      firstFrame ??= frame;
      poses.set(frame, pose);
    }
  }
  if (firstFrame === undefined) return null;

  const reportedDuration = result.performance?.source_duration_seconds;
  const sourceDuration = isPositive(reportedDuration) ? reportedDuration : (metadata?.total_frames ?? 0) / fps;
  const frameCount = Math.max(frames[frames.length - 1] + 1, isPositive(sourceDuration) ? Math.round(sourceDuration * fps) : 0);
  const duration = isPositive(sourceDuration) ? Math.max(frameCount / fps, sourceDuration) : frameCount / fps;
  const [minX, maxX] = extent(xs);
  const [minY, maxY] = extent(ys);
  return { duration, fps, startTime: firstFrame / fps, lastFrame: frameCount - 1, poses, bounds: [minX, minY, maxX, maxY] };
}

export function drawPoseLinkage(canvas: HTMLCanvasElement, linkage: PoseLinkage, seconds: number): boolean {
  const { width, height } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext('2d');
  if (!ctx || !width || !height) return false;

  const dpr = globalThis.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0a0e15';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#1c2533';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = (width / 2) % 28; x < width; x += 28) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = (height / 2) % 28; y < height; y += 28) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  const { bounds: [minX, minY, maxX, maxY], poses, fps, lastFrame } = linkage;
  const frame = Math.min(lastFrame, Math.max(0, Math.floor(seconds * fps + 1e-7)));
  const pose = poses.get(frame);
  if (!pose) return false;

  // Use one padded viewport for the entire clip and preserve the pose aspect ratio.
  const scale = Math.min(width * 0.82 / Math.max(1, maxX - minX), height * 0.78 / Math.max(1, maxY - minY));
  const offsetX = width / 2 - scale * (minX + maxX) / 2;
  const offsetY = height / 2 - scale * (minY + maxY) / 2;
  const pointX = ([x]: Point) => x * scale + offsetX;
  const pointY = ([, y]: Point) => y * scale + offsetY;
  const line = (a: Point | null | undefined, b: Point | null | undefined, color: string, weight: number) => {
    if (!a || !b) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.beginPath();
    ctx.moveTo(pointX(a), pointY(a));
    ctx.lineTo(pointX(b), pointY(b));
    ctx.stroke();
  };

  ctx.lineCap = 'round';
  const trailFrames = Math.max(1, Math.round(fps * 0.8));
  line(pose[0], pose[3], '#7f91a8', 2.5);
  for (const [side, shoulder] of [['left', 0], ['right', 3]] as const) {
    const color = WRIST_COLORS[side];
    const wrist = shoulder + 2;
    for (let i = Math.max(1, frame - trailFrames + 1); i <= frame; i++) {
      ctx.globalAlpha = 0.72 * (1 - (frame - i) / trailFrames);
      line(poses.get(i - 1)?.[wrist], poses.get(i)?.[wrist], color, 2);
    }
    ctx.globalAlpha = 1;
    line(pose[shoulder], pose[shoulder + 1], color, 3);
    line(pose[shoulder + 1], pose[wrist], color, 3);
    for (let i = shoulder; i <= wrist; i++) {
      const point = pose[i];
      if (!point) continue;
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0b1019';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pointX(point), pointY(point), i === wrist ? 6 : 4.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
  return true;
}
