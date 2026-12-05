import { useTranslation } from '../i18n';
import { Clapperboard, Layers3, Mic2, Type, WandSparkles } from 'lucide-react';
export type StudioTool = 'slide' | 'media' | 'voice' | 'text' | 'motion';
export const STUDIO_TOOLS = [
  { id: 'slide', label: 'Slide', icon: Layers3, title: 'Thuộc tính slide', detail: 'Thời lượng và thông tin slide đang chọn' },
  { id: 'media', label: 'Ảnh / Video', icon: Clapperboard, title: 'Ảnh và video', detail: 'Thêm video, cắt clip, thay ảnh slide hoặc nhập ảnh từ PDF' },
  { id: 'voice', label: 'Lời đọc', icon: Mic2, title: 'Giọng đọc AI', detail: 'Lời thuyết minh, giọng đọc và track audio' },
  { id: 'text', label: 'Chữ', icon: Type, title: 'Chữ trên slide', detail: 'Chọn ô chữ trên canvas để chỉnh trực tiếp' },
  { id: 'motion', label: 'Hiệu ứng', icon: WandSparkles, title: 'Chuyển động', detail: 'Hiệu ứng xuất hiện và biên đạo bằng AI' },
] as const;
export function WorkspaceRail({ active, onChange }: { active: StudioTool; onChange: (tool: StudioTool) => void }) {
  const t = useTranslation();
  return <nav aria-label={t("Công cụ biên tập")} className="studio-rail w-[74px] shrink-0 flex flex-col items-center gap-2 py-4 border-r border-slate-200 dark:border-white/10 bg-white dark:bg-[#17191d]">
    {STUDIO_TOOLS.map(tool => <button key={tool.id} aria-label={t(tool.title)} title={t(tool.detail)} aria-pressed={active === tool.id} onClick={() => onChange(tool.id)} className={`studio-rail-button ${active === tool.id ? 'is-active' : ''}`}><tool.icon size={21} strokeWidth={1.6} /><span>{t(tool.label)}</span></button>)}
  </nav>;
}
