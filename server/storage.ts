import fs from 'fs';
import path from 'path';
import type { ProjectData, ProjectSummary } from '../src/types/project.ts';

export const DATA_ROOT = path.resolve(process.env.S2V_DATA_DIR || path.join(process.cwd(), 'data'));
export const PROJECTS_ROOT = path.resolve(DATA_ROOT, 'projects');
export const UPLOADS_ROOT = path.resolve(DATA_ROOT, 'uploads');

const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_.-]{1,120}$/;

export function ensureDataRoots(): void {
  fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
  fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
}

export function getUploadsDir(): string {
  fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
  return UPLOADS_ROOT;
}

export function assertValidProjectId(projectId: string): string {
  if (!PROJECT_ID_RE.test(projectId)) {
    throw new Error('Mã dự án không hợp lệ.');
  }
  return projectId;
}

export function assertValidFilename(fileName: string): string {
  if (!SAFE_FILENAME_RE.test(fileName) || fileName.includes('..')) {
    throw new Error('Tên tệp không hợp lệ.');
  }
  return fileName;
}

export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Đường dẫn tệp vượt quá phạm vi thư mục cho phép.');
  }
  return resolved;
}

export function getProjectDir(projectId: string): string {
  assertValidProjectId(projectId);
  return resolveSafePath(PROJECTS_ROOT, projectId);
}

export function getSlidesDir(projectId: string): string {
  return resolveSafePath(getProjectDir(projectId), 'slides');
}

export function getMediaDir(projectId: string): string {
  return resolveSafePath(getProjectDir(projectId), 'media');
}

export function getAudioDir(projectId: string): string {
  return resolveSafePath(getProjectDir(projectId), 'audio');
}

export function getExportsDir(projectId: string): string {
  return resolveSafePath(getProjectDir(projectId), 'exports');
}

export function ensureProjectDirs(projectId: string): void {
  ensureDataRoots();
  fs.mkdirSync(getSlidesDir(projectId), { recursive: true });
  fs.mkdirSync(getMediaDir(projectId), { recursive: true });
  fs.mkdirSync(getAudioDir(projectId), { recursive: true });
  fs.mkdirSync(getExportsDir(projectId), { recursive: true });
}

export function getProjectMetaPath(projectId: string): string {
  return resolveSafePath(getProjectDir(projectId), 'project.json');
}

export function saveProject(project: ProjectData): ProjectData {
  const stored = loadProject(project.id);
  if ((stored?.slideListRevision ?? 0) > (project.slideListRevision ?? 0)) {
    throw new Error('Danh sách slide đã thay đổi. Hãy thử lại.');
  }
  ensureProjectDirs(project.id);
  project.updatedAt = Date.now();
  const metaPath = getProjectMetaPath(project.id);
  const tmpPath = `${metaPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(project, null, 2), 'utf8');
  fs.renameSync(tmpPath, metaPath);
  return project;
}

export function loadProject(projectId: string): ProjectData | null {
  try {
    assertValidProjectId(projectId);
    const metaPath = getProjectMetaPath(projectId);
    if (!fs.existsSync(metaPath)) return null;
    const raw = fs.readFileSync(metaPath, 'utf8');
    return JSON.parse(raw) as ProjectData;
  } catch {
    return null;
  }
}

export function listProjects(): ProjectSummary[] {
  ensureDataRoots();
  const entries = fs.readdirSync(PROJECTS_ROOT, { withFileTypes: true });
  const summaries: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !PROJECT_ID_RE.test(entry.name)) continue;
    const project = loadProject(entry.name);
    if (!project) continue;
    summaries.push({
      id: project.id,
      name: project.name,
      originalFileName: project.originalFileName,
      slideCount: project.slides.length,
      notesCount: project.slides.filter((s) => s.notes.trim().length > 0).length,
      readyAudioCount: project.slides.filter(
        (s) => s.audioStatus === 'ready' || s.audioStatus === 'stale'
      ).length,
      updatedAt: project.updatedAt,
    });
  }

  return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteProject(projectId: string): boolean {
  assertValidProjectId(projectId);
  const dir = getProjectDir(projectId);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}
