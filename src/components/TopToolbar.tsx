import { Film, FolderOpen, KeyRound, Layers, Moon, Play, Sun, Upload } from 'lucide-react';
import type { ProjectData, ProjectSummary } from '../types/project';
import type { AiKeySettings } from '../services/api';
interface Props {
  project: ProjectData | null; projects: ProjectSummary[];
  previewMode: 'slide' | 'video'; isDark: boolean;
  onToggleTheme: () => void; onOpenImport: () => void; onSelectProject: (id: string) => void;
  onTogglePreviewMode: () => void; onOpenExport: () => void;
  aiSettings: AiKeySettings | null; onOpenAiSettings: () => void;
}
export function TopToolbar(p: Props) {
  return <header className="studio-header flex items-center gap-4 px-5 shrink-0 h-[62px] bg-white dark:bg-[#17191d] border-b border-slate-200 dark:border-white/10 z-30">
    <div className="flex items-center gap-2.5 shrink-0"><span className="w-9 h-9 rounded-xl bg-cyan-400 grid place-items-center text-slate-950"><Film size={20} /></span><div><h1 className="text-sm font-bold tracking-tight">Slide to Video<span className="text-cyan-600 dark:text-cyan-300 ml-1">AI</span></h1><p className="text-[10px] tracking-widest text-slate-500">CREATIVE STUDIO</p></div></div>
    <div className="h-7 border-l border-slate-200 dark:border-white/10" />
    <div className="min-w-0 flex-1 flex items-center gap-2"><FolderOpen size={16} className="text-slate-400 shrink-0" /><select aria-label="Dự án đang mở" value={p.project?.id || ''} onChange={e => p.onSelectProject(e.target.value)} className="bg-transparent max-w-[340px] w-full min-w-0 text-xs font-medium focus:outline-none truncate py-2">{!p.project && <option value="">Chọn dự án</option>}{p.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select>{p.project && <span className="studio-saved hidden xl:inline-flex"><span className="w-1.5 h-1.5 bg-emerald-400 rounded-full" />Lưu trên máy</span>}</div>
    <div className="flex items-center gap-2 shrink-0"><button className="studio-secondary" onClick={p.onOpenImport}><Upload size={15} /><span className="hidden lg:inline">Nhập PPTX</span></button><button className="studio-secondary" onClick={p.onOpenAiSettings}><KeyRound size={15} /><span>API key</span><span className={`w-1.5 h-1.5 rounded-full ${p.aiSettings?.count ? 'bg-emerald-400' : 'bg-amber-400'}`} /></button><button className="studio-icon" disabled={!p.project} aria-label={p.previewMode === 'video' ? 'Xem slide' : 'Xem trước video'} title="Xem trước video" onClick={p.onTogglePreviewMode}>{p.previewMode === 'video' ? <Layers size={18} /> : <Play size={18} />}</button><button className="studio-primary" disabled={!p.project} onClick={p.onOpenExport}><Film size={16} />Xuất video</button><button className="studio-icon" onClick={p.onToggleTheme} aria-label={p.isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>{p.isDark ? <Sun size={18} /> : <Moon size={18} />}</button></div>
  </header>;
}
