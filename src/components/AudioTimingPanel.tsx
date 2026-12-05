import { useTranslation } from '../i18n';
import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { buildProjectTimeline, formatTimecode, type ProjectData, type SlideItem, type AudioEdit } from '../types/project';
export function AudioTimingPanel({ project, slide, onChange }: { project: ProjectData; slide: SlideItem; onChange: (index: number, edit: AudioEdit | null) => Promise<void> }) {
  const t = useTranslation();
  const segment = buildProjectTimeline(project.slides, project.videoSettings).segments.find(s => s.slide.index === slide.index)!;
  const [draft, setDraft] = useState({ start: String(segment.audioStart), from: String(segment.audioSourceStart), to: String(segment.audioSourceEnd) });
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  useEffect(()=>{setDraft({start:String(Number(segment.audioStart.toFixed(2))),from:String(Number(segment.audioSourceStart.toFixed(2))),to:String(Number(segment.audioSourceEnd.toFixed(2)))});setError('');},[slide.id,segment.audioStart,segment.audioSourceStart,segment.audioSourceEnd]);
  if (!slide.audioFile) return null;
  async function save(reset: boolean) {
    const edit={timelineStart:Number(draft.start),trimStart:Number(draft.from),trimEnd:Number(draft.to)};
    if (!reset && Object.values(draft).some(value=>!value.trim())) {setError(t("Nhập đủ vị trí và điểm cắt."));return;}
    setBusy(true);setError('');try{await onChange(slide.index,reset?null:edit);}catch(err){setError(err instanceof Error?err.message:t("Không lưu được voice."));}finally{setBusy(false);}
  }
  return <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
    <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100"><Volume2 className="w-4 h-4 text-emerald-500" />{" " + t("Track voice riêng")}</h2>
    {slide.audioParts !== undefined ? <>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t('Chỉnh các đoạn lời đọc trực tiếp trên timeline.')}</p>
      <button type="button" disabled={busy} onClick={() => void save(true)} className="studio-secondary">{t('Khôi phục voice gốc')}</button>
    </> : <>
    <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("Kéo thân thanh xanh lá để di chuyển. Kéo hai mép để cắt hoặc khôi phục, tối đa {0} theo file gốc.", formatTimecode(slide.audioDuration||0))}</p>
    <div className="grid grid-cols-3 gap-2">{([{key:'start',label:t("Vị trí (giây)")},{key:'from',label:t("Cắt từ (giây)")},{key:'to',label:t("Đến (giây)")}] as const).map(field=><label key={field.key} className="text-[10px] text-slate-500 dark:text-slate-400">{field.label}<input type="number" aria-label={field.label} min="0" max={field.key==='start'?86400:slide.audioDuration} step="0.01" value={draft[field.key]} disabled={busy} onChange={e=>setDraft(prev=>({...prev,[field.key]:e.target.value}))} className="w-full mt-1 px-2 py-1.5 rounded-md border border-slate-300 dark:border-[#344663] bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100" /></label>)}</div>
    <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={()=>void save(false)} className="px-3 py-1.5 text-xs rounded-md bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50">{t("Lưu voice")}</button><button disabled={busy} onClick={()=>void save(true)} className="text-[11px] text-emerald-600 dark:text-emerald-300">{t("Khôi phục voice gốc")}</button></div>
    </>}
    {error&&<p role="alert" className="text-xs text-red-500">{error}</p>}
  </section>;
}
