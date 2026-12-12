import { useLanguage, useTranslation, type InterfaceLanguage } from '../i18n';
import { CircleHelp, Film, FolderOpen, Globe2, KeyRound, Moon, SlidersHorizontal, Sun, Upload } from 'lucide-react';
import type { ProjectData, ProjectSummary } from '../types/project';
import { AppVersion } from './AppVersion';
import appIcon from '../../desktop/assets/icon.svg';

interface Props {
  project: ProjectData | null;
  projects: ProjectSummary[];
  isDark: boolean;
  advanced: boolean;
  onToggleWorkspace: () => void;
  onToggleTheme: () => void;
  onOpenImport: () => void;
  onSelectProject: (id: string) => void;
  onOpenExport: () => void;
  onOpenAiSettings: () => void;
  onGuide: () => void;
  beforeInstall: () => Promise<void>;
}

export function TopToolbar({ project, projects, isDark, advanced, onToggleWorkspace, onToggleTheme, onOpenImport, onSelectProject, onOpenExport, onOpenAiSettings, onGuide, beforeInstall }: Props) {
  const t = useTranslation();
  const { language, setLanguage } = useLanguage();
  return <header className="studio-header flex h-[62px] shrink-0 items-center gap-4 border-b border-slate-200 bg-white px-5 dark:border-white/10 dark:bg-[#17191d]">
    <div className="flex shrink-0 items-center gap-2.5">
      <img className="size-10 shrink-0" src={appIcon} alt="" />
      <div className="leading-tight">
        <h1 className="text-sm font-bold tracking-tight">Slide to Video <span className="text-cyan-700 dark:text-cyan-300">AI</span></h1>
        <AppVersion beforeInstall={beforeInstall} />
      </div>
    </div>

    <div className="flex min-w-0 flex-1 items-center gap-2 border-l border-slate-200 pl-3 dark:border-white/10">
      {projects.length > 0 && <>
        <FolderOpen size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
        <select aria-label={t("Dự án đang mở")} title={project?.name} value={project?.id || ''} onChange={event => onSelectProject(event.target.value)} className="min-w-0 w-full max-w-[340px] truncate bg-transparent py-2 text-sm font-medium">
          {!project && <option value="">{t("Mở dự án đã lưu")}</option>}
          {project && !projects.some(item => item.id === project.id) && <option value={project.id}>{project.name}</option>}
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </>}
    </div>

    <div className="flex shrink-0 items-center gap-2">
      {project && <>
        <button type="button" className="studio-secondary" onClick={onToggleWorkspace} aria-pressed={advanced}><SlidersHorizontal size={15} />{advanced ? t("Về chế độ cơ bản") : t("Chỉnh sửa nâng cao")}</button>
        {advanced && <>
          <button type="button" className="studio-secondary" onClick={onOpenImport}><Upload size={15} />{" " + t("Nhập tệp")}</button>
          <button type="button" className="studio-icon" onClick={onOpenAiSettings} title={t("Kết nối Gemini")} aria-label={t("Kết nối Gemini")}><KeyRound size={17} /></button>
          <button type="button" className="studio-primary" onClick={onOpenExport}><Film size={16} />{" " + t("Xuất MP4")}</button>
        </>}
      </>}
      <button type="button" className="studio-secondary" onClick={onGuide} title={t("Hướng dẫn")} aria-label={t("Hướng dẫn")}>
        <CircleHelp size={16} /><span className={advanced && project ? 'max-[1180px]:hidden' : ''}>{t("Hướng dẫn")}</span>
      </button>
      <div className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 text-slate-600 dark:border-white/15 dark:text-slate-300" title={t('Ngôn ngữ · Language')}>
        <Globe2 size={15} aria-hidden="true" />
        <select aria-label={t('Ngôn ngữ giao diện')} value={language} onChange={event => setLanguage(event.currentTarget.value as InterfaceLanguage)} className="bg-transparent py-2 pr-1 text-xs font-semibold">
          <option value="vi">Tiếng Việt</option>
          <option value="en">English</option>
        </select>
      </div>
      <button type="button" className="studio-icon" onClick={onToggleTheme} aria-label={isDark ? t("Chuyển sang giao diện sáng") : t("Chuyển sang giao diện tối")}>{isDark ? <Sun size={18} /> : <Moon size={18} />}</button>
    </div>
  </header>;
}
