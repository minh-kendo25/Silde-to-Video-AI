import { Clapperboard, KeyRound, Layers3, Mic2, Type, WandSparkles } from 'lucide-react';
export type StudioTool = 'slide' | 'media' | 'voice' | 'text' | 'motion';
export const STUDIO_TOOLS = [
  { id: 'slide', label: 'Slide', icon: Layers3, title: 'Thuộc tính slide', detail: 'Thời lượng và thông tin slide đang chọn' },
  { id: 'media', label: 'Media', icon: Clapperboard, title: 'Phương tiện', detail: 'Video demo, ảnh slide và tài liệu PDF' },
  { id: 'voice', label: 'Voice', icon: Mic2, title: 'Giọng đọc AI', detail: 'Lời thuyết minh, giọng đọc và track audio' },
  { id: 'text', label: 'Chữ', icon: Type, title: 'Chữ trên slide', detail: 'Chọn ô chữ trên canvas để chỉnh trực tiếp' },
  { id: 'motion', label: 'Hiệu ứng', icon: WandSparkles, title: 'Chuyển động', detail: 'Hiệu ứng xuất hiện và biên đạo bằng AI' },
] as const;
export function WorkspaceRail({ active, onChange, onSettings }: { active: StudioTool; onChange: (tool: StudioTool) => void; onSettings: () => void }) {
  return <nav aria-label="Công cụ biên tập" className="studio-rail w-[74px] shrink-0 flex flex-col items-center gap-2 py-4 border-r border-slate-200 dark:border-white/10 bg-white dark:bg-[#17191d]">
    {STUDIO_TOOLS.map(tool => <button key={tool.id} aria-label={tool.title} aria-pressed={active === tool.id} onClick={() => onChange(tool.id)} className={`studio-rail-button ${active === tool.id ? 'is-active' : ''}`}><tool.icon size={21} strokeWidth={1.6} /><span>{tool.label}</span></button>)}
    <div className="flex-1" /><button className="studio-rail-button" onClick={onSettings} aria-label="Cấu hình API key"><KeyRound size={20} /><span>API key</span></button>
  </nav>;
}
