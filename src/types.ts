export type ApiStack = 'prod' | 'dev';

export interface VideoMetadata {
  fps?: number;
  total_frames?: number;
  width?: number;
  height?: number;
  coordinate_space?: string;
}

export interface HandMetrics {
  hal_score?: number;
  duty_cycle?: number;
  frequency_hz?: number;
  n_reps?: number;
  dominant_freq?: number;
}

export type PoseGap = [startFrame: number, endFrameExclusive: number, state: 0 | 1];

export interface Subject {
  subject_id?: number;
  track_id?: number;
  side_detected?: 'left' | 'right';
  left_prediction?: number | null;
  left_confidence?: number | null;
  right_prediction?: number | null;
  right_confidence?: number | null;
  track_length?: number;
  pose_keys?: string[];
  pose_df?: Record<string, (number | null)[]>;
  pose_gaps?: Record<string, PoseGap[]>;
  left_metrics?: HandMetrics;
  right_metrics?: HandMetrics;
  vlm_annotation?: VlmAnnotation;
}

export interface VlmAnnotation {
  duration_s?: number;
  notes?: string;
  work?: [start: number, end: number][];
  elements?: [start: number, end: number, rule: string, onset: string][];
  hal_score?: number;
  frequency_hz?: number;
  duty_fraction?: number;
  action_starts?: number;
}

export interface InferenceResult {
  version: string;
  status?: string;
  message?: string;
  warnings?: (string | { code?: string; message?: string })[];
  video_metadata?: VideoMetadata;
  performance?: { source_duration_seconds?: number };
  subjects?: Subject[];
}

export interface UploadResponse {
  guid: string;
  version: string;
  presigned_url: string;
}

export type DownloadResponse = UploadResponse;

export interface StatusResponse {
  status: 'initialized' | 'waiting' | 'processing' | 'done' | 'error';
  message?: string;
}

export interface EndpointInfo {
  version: string;
  is_default?: boolean;
  endpoint_status?: string;
  num_endpoint_instances?: number;
  scaling_state?: string;
}

export interface HealthResponse {
  env?: ApiStack;
  default_version?: string;
  endpoints: EndpointInfo[];
}
