import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiStack, EndpointInfo, HandMetrics, InferenceResult } from './types';
import { HALAPIService, HealthUnavailableError } from './services/api';
import MetricCard from './components/MetricCard';
import StatusBlock from './components/StatusBlock';
import ModelSelector from './components/ModelSelector';
import PoseLinkagePanel from './components/PoseLinkagePanel';
import Timeline from './components/Timeline';
import WristMotionPanel from './components/WristMotionPanel';
import { getPoseLinkage } from './services/poseLinkage';
import { drawWristTrails, getWristMotion } from './services/wristMotion';

const ORGANIZATIONS: Record<ApiStack, string> = { prod: 'dev', dev: 'ergofactor' };
const DEFAULT_VERSION = '0.7.0';
const DOCUMENTED_MODELS: Record<ApiStack, EndpointInfo[]> = {
  prod: [{ version: DEFAULT_VERSION, is_default: true }],
  dev: [{ version: DEFAULT_VERSION, is_default: true }, { version: '0.8.1' }],
};

function handDetails(confidence?: number | null, metrics?: HandMetrics) {
  const details = [];
  if (typeof confidence === 'number') details.push(`Confidence: ${(confidence * 100).toFixed(0)}%`);
  if (typeof metrics?.n_reps === 'number') details.push(`${metrics.n_reps} ${metrics.n_reps === 1 ? 'rep' : 'reps'}`);
  if (typeof metrics?.duty_cycle === 'number') details.push(`Duty cycle: ${(metrics.duty_cycle * 100).toFixed(1)}%`);
  if (typeof metrics?.frequency_hz === 'number') details.push(`${metrics.frequency_hz.toFixed(2)} Hz`);
  return details.join(' | ');
}

const App: React.FC = () => {
  const [stack, setStack] = useState<ApiStack>('prod');
  const [organization, setOrganization] = useState(ORGANIZATIONS.prod);
  const [apiKey, setApiKey] = useState('');
  const [api, setApi] = useState<HALAPIService | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState('');
  const [healthUnavailable, setHealthUnavailable] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inferenceResult, setInferenceResult] = useState<InferenceResult | null>(null);
  const [resultVideoFile, setResultVideoFile] = useState<File | null>(null);
  const [availableModels, setAvailableModels] = useState<EndpointInfo[]>([]);
  const [selectedVersion, setSelectedVersion] = useState('');
  const [uploadMessage, setUploadMessage] = useState('Select an MP4 to upload.');
  const [statusMessage, setStatusMessage] = useState('No job selected.');
  const [downloadMessage, setDownloadMessage] = useState('Waiting for a result.');
  const [logs, setLogs] = useState<string[]>([]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const subject = inferenceResult?.subjects?.[0];
  const metadata = inferenceResult?.video_metadata;
  const poseData = subject?.pose_df;
  const poseKeys = subject?.pose_keys;
  const vlmAnnotation = inferenceResult?.version?.startsWith('0.8.') ? subject?.vlm_annotation : undefined;
  const wristMotion = useMemo(() => getWristMotion(inferenceResult), [inferenceResult]);
  const poseLinkage = useMemo(() => getPoseLinkage(inferenceResult), [inferenceResult]);

  useEffect(() => {
    if (!videoFile) {
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videoFile]);

  const addLog = (message: string) => {
    setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${message}`]);
  };

  const resetConnection = () => {
    setApi(null);
    setAvailableModels([]);
    setSelectedVersion('');
    setConnectionMessage('');
    setHealthUnavailable(false);
  };

  const connect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!organization.trim() || !apiKey.trim() || connecting || busy) return;

    resetConnection();
    setConnecting(true);
    setConnectionMessage('Checking API health…');
    const client = new HALAPIService(stack, organization.trim(), apiKey.trim());

    try {
      const health = await client.getHealth();
      if (health.env && health.env !== stack) throw new Error('The API responded from a different stack.');
      const models = health.endpoints ?? [];
      const defaultModel = models.find(model => model.version === health.default_version)
        ?? models.find(model => model.is_default)
        ?? models[0];
      setAvailableModels(models);
      setSelectedVersion(defaultModel?.version ?? '');
      setApi(client);
      setConnectionMessage(defaultModel ? 'Connected.' : 'Connected. No models were reported.');
      addLog(`Connected to ${stack === 'prod' ? 'production' : 'development'} as organization ${organization.trim()}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Health check failed.';
      setConnectionMessage(message);
      setHealthUnavailable(error instanceof HealthUnavailableError);
      addLog(message);
    } finally {
      setConnecting(false);
    }
  };

  const useDocumentedModels = () => {
    setAvailableModels(DOCUMENTED_MODELS[stack]);
    setSelectedVersion(DEFAULT_VERSION);
    setApi(new HALAPIService(stack, organization.trim(), apiKey.trim()));
    setHealthUnavailable(false);
    setConnectionMessage('Using documented models. The API will check your key on the next job request.');
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setInferenceResult(null);
    setDownloadMessage('Waiting for a result.');
    if (!/\.mp4$/i.test(file.name) && file.type !== 'video/mp4') {
      setVideoFile(null);
      setUploadMessage('Select an MP4 video.');
      setStatusMessage('No job selected.');
      event.target.value = '';
      return;
    }
    setVideoFile(file);
    setUploadMessage(`Selected: ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB).`);
    setStatusMessage('Video ready to upload.');
  };

  const loadResult = async (client: HALAPIService, guid: string, sourceVideo: File | null = null) => {
    const result = await client.downloadResults(guid, seconds => {
      setDownloadMessage(`Result pending. Retrying in ${seconds} seconds…`);
    });
    if (result.status === 'error') throw new Error(result.message || 'Inference failed.');
    setResultVideoFile(sourceVideo);
    setInferenceResult(result);
    setStatusMessage(`Job complete. GUID: ${guid}\n${stack === 'prod' ? 'Production' : 'Development'} / ${organization.trim()}`);
    setDownloadMessage(result.subjects?.length
      ? `Results ready (${result.version}).`
      : result.message || 'The result contains no subject data.');
    addLog(`Loaded result for ${guid} (${result.version}).`);
  };

  const handleUpload = async () => {
    if (!videoFile || !api || !selectedVersion || busy) return;

    setBusy(true);
    setInferenceResult(null);
    setUploadMessage('Uploading video…');
    setStatusMessage('Initializing job…');
    setDownloadMessage('Waiting for processing.');

    let uploaded = false;
    try {
      const job = await api.uploadVideo(videoFile, selectedVersion);
      uploaded = true;
      setUploadMessage(`Video uploaded. GUID: ${job.guid}`);
      addLog(`Uploaded job ${job.guid} using model ${job.version}.`);
      await api.pollUntilComplete(job.guid, (status, attempt) => {
        setStatusMessage(`Status: ${status.status} (check ${attempt})${status.message ? `\n${status.message}` : ''}`);
        addLog(`Status check ${attempt}: ${status.status}.`);
      });
      setDownloadMessage('Downloading results…');
      await loadResult(api, job.guid, videoFile);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Analysis failed.';
      if (!uploaded) setUploadMessage('Upload stopped.');
      setStatusMessage(message);
      setDownloadMessage('Result unavailable.');
      addLog(message);
    } finally {
      setBusy(false);
    }
  };

  const handleVisualize = async () => {
    if (!api || busy) return;
    const guid = prompt('Enter a job GUID from the selected stack and organization:')?.trim();
    if (!guid) return;

    setBusy(true);
    setInferenceResult(null);
    setStatusMessage(`Looking up job ${guid}…`);
    setDownloadMessage('Downloading results…');

    try {
      await loadResult(api, guid);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Result lookup failed.';
      setStatusMessage(message);
      setDownloadMessage('Result unavailable.');
      addLog(message);
    } finally {
      setBusy(false);
    }
  };

  const renderLoop = () => {
    if (videoRef.current && !videoRef.current.paused && !videoRef.current.ended) {
      drawKeypoints();
      animationFrameRef.current = requestAnimationFrame(renderLoop);
    }
  };

  const startRenderLoop = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    renderLoop();
  };

  const stopRenderLoop = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
  };

  // Setup video event listeners for render loop
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handlePlay = () => startRenderLoop();
    const handlePause = () => stopRenderLoop();
    const handleSeeked = () => {
      drawKeypoints();
      if (!video.paused) {
        startRenderLoop();
      }
    };

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('seeked', handleSeeked);
    video.addEventListener('loadedmetadata', handleSeeked);
    const resize = new ResizeObserver(drawKeypoints);
    resize.observe(video);
    handleSeeked();

    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('loadedmetadata', handleSeeked);
      resize.disconnect();
      stopRenderLoop();
    };
  }, [videoUrl, poseData, poseKeys, metadata, wristMotion]);

  const drawKeypoints = () => {
    if (!videoRef.current || !canvasRef.current || !poseKeys?.length || !poseData) {
      return;
    }

    const canvas = canvasRef.current;
    const video = videoRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = video.clientWidth;
    const height = video.clientHeight;
    if (!width || !height || !video.videoWidth || !video.videoHeight) return;

    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);

    const frame = Math.floor(video.currentTime * (metadata?.fps || 30));
    const frameData = poseData[frame];
    if (!Array.isArray(frameData)) return;

    const pose: Record<string, number> = {};
    poseKeys.forEach((key, index) => {
      const value = frameData[index];
      if (typeof value === 'number' && Number.isFinite(value)) pose[key] = value;
    });

    // The video uses object-contain. Position the overlay inside its letterbox.
    const fit = Math.min(width / video.videoWidth, height / video.videoHeight);
    const displayWidth = video.videoWidth * fit;
    const displayHeight = video.videoHeight * fit;
    ctx.save();
    ctx.translate((width - displayWidth) / 2, (height - displayHeight) / 2);
    ctx.beginPath();
    ctx.rect(0, 0, displayWidth, displayHeight);
    ctx.clip();
    const scaleX = displayWidth / (metadata?.width || video.videoWidth);
    const scaleY = displayHeight / (metadata?.height || video.videoHeight);

    // Draw bounding box
    if (pose.Box_X1 !== undefined && pose.Box_Y1 !== undefined && pose.Box_X2 !== undefined && pose.Box_Y2 !== undefined) {
      ctx.strokeStyle = 'rgba(0, 255, 0, 0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        pose.Box_X1 * scaleX,
        pose.Box_Y1 * scaleY,
        (pose.Box_X2 - pose.Box_X1) * scaleX,
        (pose.Box_Y2 - pose.Box_Y1) * scaleY
      );
    }

    if (wristMotion) drawWristTrails(ctx, wristMotion, frame, scaleX, scaleY);

    // Draw joints
    const joints = [
      { name: 'left_shoulder', x: 'X_left_shoulder', y: 'Y_left_shoulder' },
      { name: 'right_shoulder', x: 'X_right_shoulder', y: 'Y_right_shoulder' },
      { name: 'left_elbow', x: 'X_left_elbow', y: 'Y_left_elbow' },
      { name: 'right_elbow', x: 'X_right_elbow', y: 'Y_right_elbow' },
      { name: 'left_wrist', x: 'X_left_wrist', y: 'Y_left_wrist' },
      { name: 'right_wrist', x: 'X_right_wrist', y: 'Y_right_wrist' },
    ];

    const points = joints.map(j => ({
      x: pose[j.x] * scaleX,
      y: pose[j.y] * scaleY,
      name: j.name
    })).map(point => Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null);

    ctx.strokeStyle = 'rgba(255, 0, 0, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [from, to] of [[0, 2], [2, 4], [1, 3], [3, 5]]) {
      const first = points[from];
      const second = points[to];
      if (!first || !second) continue;
      ctx.moveTo(first.x, first.y);
      ctx.lineTo(second.x, second.y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 255, 0, 0.9)';
    points.forEach(point => {
      if (!point) return;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fill();
    });

    // Draw finger tips (v0.6.0+)
    const fingers = ['thumb', 'index', 'middle', 'ring', 'pinky'];
    ['left', 'right'].forEach((hand, handIdx) => {
      const wrist = points[handIdx === 0 ? 4 : 5];
      if (!wrist) return;

      fingers.forEach(finger => {
        const xKey = `X_${hand}_${finger}_tip`;
        const yKey = `Y_${hand}_${finger}_tip`;
        const x = pose[xKey];
        const y = pose[yKey];

        if (x !== undefined && y !== undefined && !isNaN(x) && !isNaN(y)) {
          const tipX = x * scaleX;
          const tipY = y * scaleY;

          // Line from wrist to tip
          ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(wrist.x, wrist.y);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

          // Tip point
          ctx.fillStyle = 'rgba(0, 255, 0, 0.9)';
          ctx.beginPath();
          ctx.arc(tipX, tipY, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    });
    ctx.restore();
  };

  return (
    <div className="min-h-screen bg-black text-zinc-100 p-6">
      <header className="max-w-7xl mx-auto flex flex-wrap gap-4 justify-between items-center mb-8 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <span className="bg-emerald-600 w-2 h-8 rounded-full"></span>
            HAL Web Demo
          </h1>
          <p className="text-zinc-500 text-sm mt-1 uppercase tracking-widest font-bold">
            Industrial Hand Activity Level Analyzer
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            type="file"
            accept=".mp4,video/mp4"
            disabled={busy}
            onChange={handleFileSelect}
            id="video-upload"
            className="hidden"
          />
          <label
            htmlFor="video-upload"
            className="cursor-pointer px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-sm font-medium rounded-lg transition-colors border border-zinc-700"
          >
            Select Video
          </label>
          <button
            onClick={handleUpload}
            disabled={!videoFile || !api || !selectedVersion || busy || connecting}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-sm font-medium rounded-lg transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)] disabled:shadow-none"
          >
            {busy ? 'Working…' : 'Upload to AWS'}
          </button>
          <button
            onClick={handleVisualize}
            disabled={!api || busy || connecting}
            className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:bg-zinc-900 disabled:text-zinc-600 text-sm font-medium rounded-lg transition-colors border border-zinc-700"
          >
            Visualize Previous Run
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column - Video & Timeline */}
        <div className="lg:col-span-7 space-y-6">
          <div hidden={!videoUrl && Boolean(poseLinkage)}
            className="relative aspect-video bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-800 shadow-2xl">
            {videoUrl ? (
              <>
                <video
                  ref={videoRef}
                  src={videoUrl}
                  className="w-full h-full object-contain"
                  controls
                />
                {poseData && poseKeys?.length ? (
                  <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
                ) : null}
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-zinc-600 border-2 border-dashed border-zinc-800 m-4 rounded-xl">
                <svg className="w-16 h-16 mb-4 opacity-20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                <p className="text-sm font-medium">Awaiting Video Input</p>
              </div>
            )}
          </div>

          {poseLinkage && (
            <PoseLinkagePanel linkage={poseLinkage} videoRef={videoRef}
              videoUrl={resultVideoFile === videoFile ? videoUrl : null} />
          )}

          {wristMotion && (
            <WristMotionPanel motion={wristMotion} videoRef={videoRef} videoUrl={videoUrl} />
          )}

          {vlmAnnotation && (
            <Timeline
              annotation={vlmAnnotation}
              resultDuration={metadata?.fps && metadata.total_frames ? metadata.total_frames / metadata.fps : undefined}
              videoRef={videoRef}
              videoUrl={videoUrl}
            />
          )}

          {/* Status Blocks */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatusBlock title="Upload" message={uploadMessage} />
            <StatusBlock title="Status" message={statusMessage} />
            <StatusBlock title="Download" message={downloadMessage} />
          </div>
        </div>

        {/* Right Column - Metrics & Model Selection */}
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={connect} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-400">HAL API connection</h2>
            <fieldset disabled={busy || connecting} className="space-y-3 disabled:opacity-70">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-zinc-400">
                  Stack
                  <select
                    value={stack}
                    onChange={event => {
                      const next = event.target.value as ApiStack;
                      setStack(next);
                      setOrganization(ORGANIZATIONS[next]);
                      setApiKey('');
                      resetConnection();
                    }}
                    className="mt-1 block w-full p-2 text-sm text-white rounded-lg border border-zinc-700 bg-zinc-950"
                  >
                    <option value="prod">Production</option>
                    <option value="dev">Development</option>
                  </select>
                </label>
                <label className="text-xs text-zinc-400">
                  Organization
                  <input
                    required
                    value={organization}
                    onChange={event => {
                      setOrganization(event.target.value);
                      resetConnection();
                    }}
                    className="mt-1 block w-full p-2 text-sm text-white rounded-lg border border-zinc-700 bg-zinc-950"
                  />
                </label>
              </div>
              <label className="block text-xs text-zinc-400">
                {stack === 'prod' ? 'Production or demo API key' : 'Development API key'}
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={apiKey}
                  onChange={event => {
                    setApiKey(event.target.value);
                    resetConnection();
                  }}
                  className="mt-1 block w-full p-2 text-sm text-white rounded-lg border border-zinc-700 bg-zinc-950"
                />
              </label>
              <button type="submit" className="rounded-lg bg-zinc-700 hover:bg-zinc-600 px-4 py-2 text-sm font-medium">
                {api ? 'Refresh models' : 'Connect'}
              </button>
            </fieldset>
            {connectionMessage && <p role="status" className="text-sm text-zinc-300">{connectionMessage}</p>}
            {healthUnavailable && (
              <button type="button" onClick={useDocumentedModels}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium hover:bg-zinc-800">
                Use documented models
              </button>
            )}
            {availableModels.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400">Inference model</h3>
                <ModelSelector
                  models={availableModels}
                  selectedVersion={selectedVersion}
                  onSelect={setSelectedVersion}
                  disabled={busy || connecting}
                />
              </div>
            )}
          </form>

          {vlmAnnotation && (
            <MetricCard
              label="Bounded Sigmoid HAL"
              value={vlmAnnotation.hal_score?.toFixed(2) ?? 'N/A'}
              color="text-emerald-400"
              subtitle={subject?.side_detected ? `Analyzed hand: ${subject.side_detected}` : undefined}
            />
          )}

          {subject && !vlmAnnotation && (
            <div className="grid grid-cols-2 gap-4">
              <MetricCard
                label="Right HAL"
                value={subject.right_prediction ?? subject.right_metrics?.hal_score ?? 'N/A'}
                color="text-emerald-400"
                subtitle={handDetails(subject.right_confidence, subject.right_metrics)}
              />
              <MetricCard
                label="Left HAL"
                value={subject.left_prediction ?? subject.left_metrics?.hal_score ?? 'N/A'}
                subtitle={handDetails(subject.left_confidence, subject.left_metrics)}
              />
            </div>
          )}

          {inferenceResult && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400">Result details</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-zinc-500">Version</dt><dd>{inferenceResult.version}</dd></div>
                {metadata?.width && metadata.height ? (
                  <div><dt className="text-zinc-500">Resolution</dt><dd>{metadata.width} × {metadata.height}</dd></div>
                ) : null}
                {typeof metadata?.fps === 'number' && (
                  <div><dt className="text-zinc-500">FPS</dt><dd>{metadata.fps.toFixed(2)}</dd></div>
                )}
                {typeof metadata?.total_frames === 'number' && (
                  <div><dt className="text-zinc-500">Total frames</dt><dd>{metadata.total_frames}</dd></div>
                )}
              </dl>
              {Boolean(inferenceResult.warnings?.length) && (
                <ul className="text-yellow-300 text-sm list-disc pl-5">
                  {inferenceResult.warnings?.map((warning, index) => {
                    const message = typeof warning === 'string' ? warning : warning?.message || warning?.code;
                    return message ? <li key={index}>{message}</li> : null;
                  })}
                </ul>
              )}
            </div>
          )}

          {/* Logs */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-zinc-800 bg-zinc-800/50">
              <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-400">Activity log</h4>
            </div>
            <div className="max-h-64 overflow-y-auto p-4 bg-zinc-950 font-mono text-xs text-zinc-400 space-y-1">
              {logs.length === 0 ? (
                <div className="text-zinc-600">Logs will appear here...</div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} className="hover:bg-zinc-900 px-2 py-1 rounded">
                    {log}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;
