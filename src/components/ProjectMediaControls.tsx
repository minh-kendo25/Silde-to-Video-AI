import { useTranslation } from '../i18n';
import { useRef, useState } from 'react';
import { FileUp, ImagePlus, Loader2 } from 'lucide-react';
export function ProjectMediaControls({ index, onImportPdf, onReplaceImage }: { index: number; onImportPdf: (file: File) => Promise<void>; onReplaceImage: (index: number, file: File) => Promise<void> }) {
  const t = useTranslation();
  const pdf = useRef<HTMLInputElement>(null), image = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function useFile(input: HTMLInputElement, action: (file: File) => Promise<void>) { const file = input.files?.[0]; input.value = ''; if (!file) return; setBusy(true); try { await action(file); } finally { setBusy(false); } }
  return <section className="p-4 space-y-3 border-b border-slate-200 dark:border-white/10"><h3 className="text-xs font-semibold">{t("Ảnh và tài liệu slide")}</h3><p className="text-xs text-slate-500 leading-relaxed">{t("Thay ảnh một slide, hoặc dùng các trang PDF để thay ảnh theo thứ tự.")}</p><div className="grid gap-2"><button className="studio-secondary justify-start" disabled={busy} onClick={() => image.current?.click()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}{t("Đổi ảnh slide") + " "}{index}</button><button className="studio-secondary justify-start" disabled={busy} onClick={() => pdf.current?.click()}><FileUp size={15} />{t("Nhập PDF ảnh slide")}</button></div><input ref={pdf} type="file" accept=".pdf,application/pdf" className="hidden" aria-label={t("Tệp PDF thay ảnh slide")} onChange={e => void useFile(e.currentTarget, onImportPdf)} /><input ref={image} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label={t("Ảnh thay slide")} onChange={e => void useFile(e.currentTarget, f => onReplaceImage(index, f))} /></section>;
}
