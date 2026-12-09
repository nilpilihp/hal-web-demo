import type {
  ApiStack,
  DownloadResponse,
  HealthResponse,
  InferenceResult,
  StatusResponse,
  UploadResponse,
} from '../types';

const API_BASE_URL = 'https://ue7v1pazxb.execute-api.us-west-2.amazonaws.com';

const HEALTH_TIMEOUT_MS = 35_000;

export class HealthUnavailableError extends Error {}

const delay = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

interface ApiErrorBody {
  error?: string;
  error_code?: string;
  message?: string;
  Message?: string;
  retry_after_seconds?: number;
}

async function readError(response: Response): Promise<ApiErrorBody> {
  const body: unknown = await response.json().catch(() => null);
  return body && typeof body === 'object' ? body : {};
}

function apiError(response: Response, body: ApiErrorBody, action: string): Error {
  if (response.status === 403) {
    return new Error('Access denied. Check the API key for the selected stack.');
  }
  const detail = body.Message || body.error || body.message || response.statusText;
  const code = body.error_code ? ` [${body.error_code}]` : '';
  return new Error(`${action} failed (HTTP ${response.status})${code}${detail ? `: ${detail}` : ''}`);
}

export class HALAPIService {
  private readonly baseUrl: string;
  private readonly organization: string;
  private readonly apiKey: string;

  constructor(stack: ApiStack, organization: string, apiKey: string) {
    this.baseUrl = stack === 'dev' ? `${API_BASE_URL}/dev` : API_BASE_URL;
    this.organization = encodeURIComponent(organization);
    this.apiKey = apiKey;
  }

  private request(path: string, version?: string, signal?: AbortSignal): Promise<Response> {
    const headers: Record<string, string> = { 'x-api-key': this.apiKey };
    if (version) headers['x-api-version'] = version;
    return fetch(`${this.baseUrl}${path}`, { headers, cache: 'no-store', signal });
  }

  async getHealth(): Promise<HealthResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    try {
      const response = await this.request('/health', undefined, controller.signal);
      if (response.status >= 500) {
        throw new HealthUnavailableError(`The health endpoint is unavailable (HTTP ${response.status}).`);
      }
      if (!response.ok) throw apiError(response, await readError(response), 'Health check');
      return await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw new HealthUnavailableError('The health check timed out.');
      if (error instanceof TypeError) {
        throw new HealthUnavailableError('The browser could not read a response from the health endpoint.');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async uploadVideo(videoFile: File, version: string): Promise<UploadResponse> {
    const timestamp = new Date().toISOString().replace(/\D/g, '');
    const videoName = `web_upload_${timestamp}.mp4`;
    const response = await this.request(`/upload/${this.organization}/${videoName}`, version);
    if (!response.ok) throw apiError(response, await readError(response), 'Upload initialization');

    const upload: UploadResponse = await response.json();
    if (!upload.guid || !upload.presigned_url) {
      throw new Error('The HAL API did not return a job GUID and upload URL.');
    }

    const put = await fetch(upload.presigned_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body: videoFile,
    });
    if (!put.ok) {
      throw new Error(`Video upload failed (HTTP ${put.status}). Job GUID: ${upload.guid}`);
    }

    return upload;
  }

  async getStatus(guid: string): Promise<StatusResponse> {
    const response = await this.request(`/status/${this.organization}/${encodeURIComponent(guid)}`);
    if (response.status === 404) {
      throw new Error('Job not found. Check the GUID, stack, and organization.');
    }
    if (!response.ok) throw apiError(response, await readError(response), 'Status check');
    return response.json();
  }

  async downloadResults(guid: string, onPending?: (seconds: number) => void): Promise<InferenceResult> {
    const path = `/download/${this.organization}/${encodeURIComponent(guid)}`;
    const maxAttempts = 6;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const response = await this.request(path);
      if (response.ok) {
        const download: DownloadResponse = await response.json();
        if (!download.presigned_url) throw new Error('The HAL API did not return a result URL.');

        const result = await fetch(download.presigned_url);
        if (!result.ok) throw new Error(`Result fetch failed (HTTP ${result.status})`);
        const data: InferenceResult = await result.json();
        return { ...data, version: data.version || download.version };
      }

      if (response.status === 404) {
        throw new Error('Job not found. Check the GUID, stack, and organization.');
      }
      const body = await readError(response);
      if (response.status !== 409 || body.error_code !== 'RESULT_NOT_READY') {
        throw apiError(response, body, 'Result lookup');
      }
      if (attempt === maxAttempts) {
        throw new Error('The result is still pending. Retry using the same stack, organization, and GUID.');
      }

      const retryHeader = response.headers.get('Retry-After');
      const seconds = Number(retryHeader ?? body.retry_after_seconds ?? 20);
      const retrySeconds = Number.isFinite(seconds) && seconds >= 0 ? seconds : 20;
      onPending?.(retrySeconds);
      await delay(retrySeconds * 1000);
    }

    throw new Error('Result lookup timed out.');
  }

  async pollUntilComplete(
    guid: string,
    onProgress: (status: StatusResponse, attempt: number) => void,
    maxAttempts = 60,
    intervalMs = 30_000,
  ): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const status = await this.getStatus(guid);
      onProgress(status, attempt);

      if (status.status === 'done') return;
      if (status.status === 'error') throw new Error(status.message || 'Inference failed.');
      if (attempt < maxAttempts) await delay(intervalMs);
    }

    throw new Error('Processing timed out. Use the job GUID to check again later.');
  }
}
