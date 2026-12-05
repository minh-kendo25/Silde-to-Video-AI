import { buildProjectTimeline, type ProjectData } from '../src/types/project.ts';
import { saveProject } from './storage.ts';

export function removeProjectSlide(project: ProjectData, index: number): ProjectData {
  if (!project.slides.some(slide => slide.index === index)) throw new Error('Không tìm thấy slide.');
  if (project.slides.length === 1) throw new Error('Dự án cần giữ ít nhất một slide.');

  const previous = buildProjectTimeline(project.slides, project.videoSettings);
  const previousStarts = new Map(previous.segments.map(segment => [segment.slide.id, segment.startTime]));
  const remaining = project.slides.filter(slide => slide.index !== index);
  const timeline = buildProjectTimeline(remaining, project.videoSettings);
  project.slides = timeline.segments.map(({ slide, startTime }) => {
    const change = startTime - (previousStarts.get(slide.id) ?? startTime);
    const shift = (edit: NonNullable<typeof slide.audioEdit>) => ({ ...edit, timelineStart: Math.max(0, edit.timelineStart + change) });
    return { ...slide, audioEdit: slide.audioEdit && shift(slide.audioEdit), audioParts: slide.audioParts?.map(shift) };
  });
  project.slideListRevision = (project.slideListRevision ?? 0) + 1;
  delete project.lastExportFile;
  delete project.lastExportAt;
  delete project.lastExportResolution;
  // In-flight exports use their own snapshots, with references to the original files.
  return saveProject(project);
}
