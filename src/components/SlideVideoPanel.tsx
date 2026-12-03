import { useRef, useState } from 'react';
import { Film, Loader2, Upload, Trash2, Play } from 'lucide-react';
import { formatTimecode, type ProjectData, type SlideItem } from '../types/project';
import { getSlideVideoUrl } from '../services/api';

interface Props {
  project: ProjectData;
  slide: SlideItem;
  onUpload: (index: number, file: File) => Promise<void>;
  onRemove: (index: number) => Promise<void>;
  onMute: (index: number, muted: boolean) => Promise<void>;
  onPreview: (index: number) => void;
}
export function SlideVideoPanel({ project, slide, onUpload, onRemove, onMute, onPreview }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingMuted, setPendingMuted] = useState<boolean | null>(null);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : 'Không thể cập nhật video.'); }
    finally { setBusy(false); }
  }
  const clip = slide.videoClip;
  return <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100"><Film className="w-4 h-4 text-violet-500" /> Video demo · Slide {slide.index}</div>
    <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Video phát sau phần slide; voice có track riêng. Có trong bản MP4 xuất ra.</p>
    <input ref={input} type="file" accept=".mp4,.webm,.mov,.m4v,video/mp4,video/webm,video/quicktime" aria-label="Chọn video cho slide" className="hidden" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = '';
      if (!file) return;
      if (file.size > 150 * 1024 * 1024) { setError('Video tối đa 150 MB.'); return; }
      void perform(() => onUpload(slide.index, file));
    }} />
    {clip && <>
      <video key={clip.fileName} src={getSlideVideoUrl(project.id, slide)!} controls preload="metadata" muted={clip.muted} className="w-full aspect-video rounded-lg bg-black" aria-label="Video demo đã gắn" />
      <div className="text-xs text-slate-700 dark:text-slate-200 truncate" title={clip.originalName}>{clip.originalName}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{formatTimecode(clip.duration)} · {clip.width}×{clip.height} · Sau slide</div>
      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={pendingMuted ?? clip.muted} disabled={busy || !clip.hasAudio} onChange={e => { const muted = e.currentTarget.checked; setPendingMuted(muted); void perform(async () => { try { await onMute(slide.index, muted); } finally { setPendingMuted(null); } }); }} /> Tắt âm thanh video{!clip.hasAudio ? ' (clip không có âm thanh)' : ''}</label>
    </>}
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-violet-600 text-white text-xs font-medium hover:bg-violet-700 disabled:opacity-50">{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}{busy ? 'Đang xử lý…' : clip ? 'Thay video' : 'Thêm video'}</button>
      {clip && <><button disabled={busy} onClick={() => onPreview(slide.index)} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-violet-600 dark:text-violet-300"><Play className="w-3.5 h-3.5" /> Xem trên timeline</button><button disabled={busy} aria-label="Gỡ video khỏi slide" title="Gỡ video khỏi slide" onClick={() => void perform(() => onRemove(slide.index))} className="p-1.5 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"><Trash2 className="w-3.5 h-3.5" /></button></>}
    </div>
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    <p className="text-[10px] text-slate-400">MP4, WebM, MOV · Tối đa 150 MB / 30 phút</p>
  </section>;
}
