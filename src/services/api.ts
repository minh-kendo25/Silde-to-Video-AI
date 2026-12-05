import { translate as t } from '../i18n';
import type {
  ExportJobStatus,
  AudioEdit,
  MotionPreset,
  ProjectData,
  ProjectSummary,
  SlideItem,
  SlideScene,
  VideoSettings,
  VideoClipEdit,
  VoiceConfig,
  EditableTextBox,
  TextBoxEdit,
} from '../types/project';

export async function fetchTextBoxesApi(projectId: string, slideIndex: number): Promise<{ boxes: EditableTextBox[]; supported: boolean; message?: string }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/textboxes`));
}

export interface LiveTextEditorData {
  boxes: EditableTextBox[];
  originalBoxes: EditableTextBox[];
  supported: boolean;
  backgroundFile?: string;
  edits?: Record<string, TextBoxEdit>;
  message?: string;
}
export async function fetchLiveTextApi(projectId: string, index: number): Promise<LiveTextEditorData> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/live-text`));
}
export async function saveLiveTextApi(projectId: string, index: number, input: { backgroundFile: string; edits: Record<string, TextBoxEdit>; layers: Record<string, string>; poster: string }): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/live-text`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
}

export async function updateTextBoxApi(projectId: string, slideIndex: number, shapeId: string, patch: TextBoxEdit | null): Promise<{ project: ProjectData; boxes: EditableTextBox[]; supported: boolean }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/textboxes/${encodeURIComponent(shapeId)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch === null ? { reset: true } : patch),
  }));
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    const statusHint =
      res.status === 413
        ? 'Tệp quá lớn vượt giới hạn của máy chủ proxy (HTTP 413).'
        : res.status === 504 || res.status === 502 || res.status === 503
          ? `Máy chủ tạm thời quá tải hoặc hết thời gian chờ (HTTP ${res.status}). Vui lòng thử lại.`
          : `Phản hồi không phải JSON từ máy chủ (HTTP ${res.status}).`;
    throw new Error(t(statusHint));
  }
  if (!res.ok) {
    throw new Error(t(typeof data?.error === 'string' ? data.error : `Lỗi máy chủ (HTTP ${res.status})`));
  }
  return data as T;
}

export async function fetchHealth(): Promise<{
  ok: boolean;
  capabilities: { powerPoint?: boolean; libreOffice: boolean; ghostscript: boolean; ffmpeg: boolean };
}> {
  const res = await fetch('/api/health');
  return parseJsonResponse(res);
}

export async function fetchProjects(): Promise<ProjectSummary[]> {
  const res = await fetch('/api/projects');
  const data = await parseJsonResponse<{ projects: ProjectSummary[] }>(res);
  return data.projects;
}

export async function fetchProject(projectId: string): Promise<ProjectData> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
  const data = await parseJsonResponse<{ project: ProjectData }>(res);
  return data.project;
}

export async function deleteProjectApi(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res);
}

export async function deleteSlideApi(projectId: string, index: number): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}`, { method: 'DELETE' }));
}

const CHUNK_SIZE = 4 * 1024 * 1024; // 4MB chunks cleanly stay below Cloud Run's 32MB limit

export async function uploadPresentationFile(
  file: File,
  animate: boolean,
  onProgress?: (percent: number, stageMessage: string) => void
): Promise<ProjectData> {
  onProgress?.(3, 'Đang chuẩn bị tải tệp…');

  // 1. Initialize chunked upload session
  const initRes = await fetch('/api/projects/import/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      totalSize: file.size,
      animate,
    }),
  });
  const { uploadId } = await parseJsonResponse<{ uploadId: string }>(initRes);

  // 2. Upload file in <= 4MB binary chunks
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
  let uploadedBytes = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const slice = file.slice(start, end);

    const chunkRes = await fetch(
      `/api/projects/import/chunk/${encodeURIComponent(uploadId)}?index=${i}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: slice,
      }
    );
    await parseJsonResponse(chunkRes);

    uploadedBytes = end;
    const uploadPct = Math.round((uploadedBytes / Math.max(1, file.size)) * 100);
    const overallPct = Math.min(45, Math.max(5, Math.round(uploadPct * 0.45)));
    onProgress?.(overallPct, `Đang tải lên máy chủ (${uploadPct}%)...`);
  }

  // 3. Finalize and start async server-side PPTX parsing + rendering job
  onProgress?.(48, 'Đang đọc tài liệu…');
  const finRes = await fetch(`/api/projects/import/finalize/${encodeURIComponent(uploadId)}`, {
    method: 'POST',
  });
  const { job: initialJob } = await parseJsonResponse<{
    job: {
      id: string;
      status: 'running' | 'completed' | 'error';
      progress: number;
      message: string;
      project?: ProjectData;
      error?: string;
    };
  }>(finRes);

  // 4. Poll import job until completion (avoids gateway timeouts on large decks)
  let current = initialJob;
  while (current.status === 'running') {
    const scaledPct = Math.min(99, 48 + Math.round((current.progress / 100) * 51));
    onProgress?.(scaledPct, current.message || 'Đang kết xuất hình ảnh slide...');
    await new Promise((r) => setTimeout(r, 450));

    const pollRes = await fetch(
      `/api/projects/import-jobs/${encodeURIComponent(current.id)}`
    );
    const pollData = await parseJsonResponse<{ job: typeof current }>(pollRes);
    current = pollData.job;
  }

  if (current.status === 'error' || !current.project) {
    throw new Error(current.error || 'Không thể đọc tài liệu này.');
  }

  onProgress?.(100, 'Hoàn tất trích xuất slide!');
  return current.project;
}

export async function importPdfSlidesApi(
  projectId: string,
  file: File
): Promise<{ project: ProjectData; updatedCount: number }> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/import-pdf`, {
    method: 'POST',
    body: formData,
  });
  return parseJsonResponse(res);
}

export async function replaceSlideImageApi(
  projectId: string,
  slideIndex: number,
  file: File
): Promise<{ slide: SlideItem; project: ProjectData }> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/image`,
    {
      method: 'POST',
      body: formData,
    }
  );
  return parseJsonResponse(res);
}

export async function updateProjectApi(
  projectId: string,
  patch: {
    name?: string;
    globalVoice?: VoiceConfig;
    videoSettings?: VideoSettings;
  }
): Promise<ProjectData> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonResponse<{ project: ProjectData }>(res);
  return data.project;
}

export async function updateSlideApi(
  projectId: string,
  slideIndex: number,
  patch: {
    notes?: string;
    durationOverride?: number | null;
    audioEdit?: AudioEdit | null;
    audioParts?: AudioEdit[];
    audioGeneratedAt?: number | null;
    useCustomVoice?: boolean;
    voiceOverride?: VoiceConfig;
  }
): Promise<{ slide: SlideItem; project: ProjectData }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  return parseJsonResponse(res);
}

export async function generateSlideAudioApi(
  projectId: string,
  slideIndex: number,
  payload?: { notes?: string; voice?: VoiceConfig }
): Promise<{ slide: SlideItem; project: ProjectData }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/generate-audio`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }
  );
  return parseJsonResponse(res);
}

export async function startFullExportApi(
  projectId: string,
  videoSettings: VideoSettings
): Promise<ExportJobStatus> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/export-video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoSettings }),
  });
  const data = await parseJsonResponse<{ job: ExportJobStatus }>(res);
  return data.job;
}

export async function startSingleSlideExportApi(
  projectId: string,
  slideIndex: number,
  videoSettings: VideoSettings
): Promise<ExportJobStatus> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/export-video`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoSettings }),
    }
  );
  const data = await parseJsonResponse<{ job: ExportJobStatus }>(res);
  return data.job;
}

export function subscribeExportJobStream(
  projectId: string,
  jobId: string,
  onUpdate: (job: ExportJobStatus) => void,
  onError?: (err: string) => void
): () => void {
  const url = `/api/projects/${encodeURIComponent(projectId)}/export-jobs/${encodeURIComponent(jobId)}/stream`;
  const source = new EventSource(url);

  source.onmessage = (event) => {
    try {
      const parsed = JSON.parse(event.data) as ExportJobStatus;
      onUpdate(parsed);
      if (parsed.status === 'completed' || parsed.status === 'error') {
        source.close();
      }
    } catch {
      // ignore malformed keepalive
    }
  };

  source.onerror = () => {
    source.close();
    // Fallback single poll to verify final state
    fetch(`/api/projects/${encodeURIComponent(projectId)}/export-jobs/${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.job) {
          onUpdate(d.job as ExportJobStatus);
        } else if (onError) {
          onError('Mất kết nối theo dõi tiến trình xuất video.');
        }
      })
      .catch(() => {
        if (onError) onError('Mất kết nối theo dõi tiến trình xuất video.');
      });
  };

  return () => source.close();
}

export function getSlideImageUrl(projectId: string, slide: SlideItem): string {
  return `/api/projects/${encodeURIComponent(projectId)}/files/slides/${encodeURIComponent(
    slide.imageFile
  )}?v=${slide.imageUpdatedAt}`;
}

export function getSlideAssetUrl(
  projectId: string,
  fileName: string,
  version?: number
): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/files/slides/${encodeURIComponent(
    fileName
  )}`;
  return version ? `${base}?v=${version}` : base;
}

export function getSlideAudioUrl(
  projectId: string,
  slide: SlideItem,
  download = false
): string | null {
  if (!slide.audioFile) return null;
  const base = `/api/projects/${encodeURIComponent(projectId)}/files/audio/${encodeURIComponent(
    slide.audioFile
  )}`;
  const params = new URLSearchParams();
  if (slide.audioGeneratedAt) params.set('v', String(slide.audioGeneratedAt));
  if (download) params.set('download', '1');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function getAudioZipDownloadUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/audio-zip`;
}

export function getExportVideoUrl(
  projectId: string,
  fileName: string,
  download = false
): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/files/exports/${encodeURIComponent(
    fileName
  )}`;
  return download ? `${base}?download=1` : base;
}

export async function getSlideSceneApi(
  projectId: string,
  slideIndex: number
): Promise<SlideScene | null> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/scene`
  );
  if (!res.ok) return null;
  const data = await parseJsonResponse<{ scene: SlideScene | null }>(res);
  return data.scene;
}

export async function choreographSlideApi(
  projectId: string,
  slideIndex: number
): Promise<{ project: ProjectData; scene: SlideScene | null; usedAi: boolean; warning?: string }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/slides/${slideIndex}/choreograph`,
    { method: 'POST' }
  );
  return parseJsonResponse(res);
}

export async function choreographAllSlidesApi(
  projectId: string,
  payload: { mode: 'ai' | 'preset'; preset?: MotionPreset }
): Promise<{ project: ProjectData; usedAi: boolean; aiCount?: number }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/choreograph-all`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseJsonResponse(res);
}

export function getSlideVideoUrl(projectId: string, slide: SlideItem): string | null {
  return slide.videoClip ? `/api/projects/${encodeURIComponent(projectId)}/files/media/${encodeURIComponent(slide.videoClip.fileName)}` : null;
}

export async function uploadSlideVideoApi(projectId: string, index: number, file: File): Promise<{ project: ProjectData }> {
  const form = new FormData();
  form.append('file', file);
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/video`, { method: 'POST', body: form }));
}

export async function removeSlideVideoApi(projectId: string, index: number): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/video`, { method: 'DELETE' }));
}

export async function muteSlideVideoApi(projectId: string, index: number, muted: boolean): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/video`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ muted }) }));
}

export async function editSlideVideoApi(projectId: string, index: number, edit: VideoClipEdit): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/video`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edit),
  }));
}

export async function importPowerPointVideoApi(projectId: string, index: number): Promise<{ project: ProjectData }> {
  return parseJsonResponse(await fetch(`/api/projects/${encodeURIComponent(projectId)}/slides/${index}/powerpoint-video`, { method: 'POST' }));
}

export interface AiKeySettings {
  source: 'local' | 'environment' | 'none';
  keys: { id: string; suffix: string }[];
  count: number;
}
export const fetchAiSettings = (): Promise<AiKeySettings> => fetch('/api/settings/ai').then(parseJsonResponse<AiKeySettings>);
export const addPersonalApiKey = (key: string): Promise<AiKeySettings> => fetch('/api/settings/ai/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }).then(parseJsonResponse<AiKeySettings>);
export const removePersonalApiKey = (id: string): Promise<AiKeySettings> => fetch(`/api/settings/ai/keys/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(parseJsonResponse<AiKeySettings>);
export const testPersonalApiKey = (input: { id: string } | { key: string }): Promise<{ ok: boolean; message: string }> => fetch('/api/settings/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }).then(parseJsonResponse<{ ok: boolean; message: string }>);
