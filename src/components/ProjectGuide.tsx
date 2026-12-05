import { useTranslation } from '../i18n';
import { Check, Download, Mic2, Play, Upload } from 'lucide-react';

interface Props {
  slideCount: number;
  readyVoices: number;
  hasPreviewed: boolean;
  exported: boolean;
  previewing: boolean;
  onImport: () => void;
  onNarrate: () => void;
  onPreview: () => void;
  onExport: () => void;
}

export function ProjectGuide({ slideCount, readyVoices, hasPreviewed, exported, previewing, onImport, onNarrate, onPreview, onExport }: Props) {
  const t = useTranslation();
  const steps = [
    { label: t("Nhập tài liệu"), detail: t("{0} slide · Nhập tệp mới", slideCount), icon: Upload, done: true, action: onImport },
    { label: t("Lời đọc"), detail: t("{0}/{1} slide có giọng", readyVoices, slideCount), icon: Mic2, done: readyVoices === slideCount, action: onNarrate },
    { label: t("Xem thử"), detail: hasPreviewed ? t("Phát lại") : t("Kiểm tra hình và tiếng"), icon: Play, done: hasPreviewed, action: onPreview },
    { label: t("Xuất MP4"), detail: exported ? t("Tải hoặc xuất lại video") : t("Chọn chất lượng và tải"), icon: Download, done: exported, action: onExport },
  ];

  return <nav aria-label={t("Các bước làm video")} className="grid grid-cols-4 gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-white/10 dark:bg-[#17191d]">
    {steps.map((step, i) => <button type="button" key={step.label} onClick={step.action} aria-current={i === (previewing ? 2 : 1) ? 'step' : undefined} className="group flex min-w-0 items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left hover:border-cyan-500 aria-[current=step]:border-cyan-500 aria-[current=step]:bg-cyan-50 dark:border-white/10 dark:aria-[current=step]:border-cyan-500 dark:aria-[current=step]:bg-cyan-400/10">
      <step.icon size={18} className="shrink-0 text-cyan-700 dark:text-cyan-300" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{i + 1}. {step.label}</span>
        <span className="block truncate text-xs text-slate-600 dark:text-slate-300" title={step.detail}>{step.detail}</span>
      </span>
      {step.done && <Check size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-label={t("Đã xong")} />}
    </button>)}
  </nav>;
}
