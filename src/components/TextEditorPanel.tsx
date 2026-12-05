import { useTranslation } from '../i18n';
import { useEffect, useRef } from 'react';
import { Bold, Italic, Loader2, RotateCcw, Type } from 'lucide-react';
import type { EditableTextBox, TextBoxEdit } from '../types/project';

export interface TextEditorPanelProps {
  enabled: boolean;
  loading: boolean;
  status: string;
  message?: string;
  boxes: EditableTextBox[];
  selectedId: string | null;
  onToggle: () => void;
  onSelect: (id: string) => void;
  onChange: (patch: TextBoxEdit) => void;
  onReset: () => void;
  onRetry: () => void;
}
const fonts = ['Arial', 'Calibri', 'Aptos', 'Inter', 'Inter SemiBold', 'Roboto', 'Arimo', 'Times New Roman', 'Georgia', 'Montserrat', 'Be Vietnam Pro', 'Segoe UI', 'Verdana'];
const input = 'w-full min-w-0 rounded-md border border-slate-200 dark:border-[#2A374E] bg-white dark:bg-[#0B0F17] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500';
export function TextEditorPanel({ enabled, loading, status, message, boxes, selectedId, onToggle, onSelect, onChange, onReset, onRetry }: TextEditorPanelProps) {
  const t = useTranslation();
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => { if (enabled) panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [enabled]);
  const box = boxes.find(b => b.id === selectedId);
  const draft: TextBoxEdit = box ? { text: box.text, ...box.style, width: Math.round(box.bbox.w * 100) / 100, height: Math.round(box.bbox.h * 100) / 100 } : {};
  const change = onChange;
  return <section ref={panelRef} className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
    <button type="button" onClick={onToggle} aria-pressed={enabled} className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-2 text-xs font-semibold ${enabled ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-[#1A2232] text-slate-800 dark:text-slate-100'}`}>
      <span className="flex items-center gap-2"><Type className="w-4 h-4" />{t("Chỉnh chữ trên slide")}</span><span>{enabled ? t("Đang bật") : t("Mở")}</span>
    </button>
    {enabled && <>
      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{t("Bấm một lần vào chữ để chọn. Kéo tay nắm để đổi kích thước; kéo mép khung để di chuyển. Thay đổi hiện ngay và tự lưu.")}</p>
      {loading ? <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" />{t("Đang chuẩn bị slide lần đầu…")}</p> : message ? <p role="status" className="text-xs text-amber-600 dark:text-amber-300">{message}</p> : !boxes.length ? <p className="text-xs text-slate-500">{t("Slide không có textbox để chỉnh. Chữ nằm sẵn trong ảnh không thể chọn riêng.")}</p> : <>
        <label className="block text-[11px] text-slate-500">{t("Ô chữ")}<select aria-label={t("Ô chữ")} title={box?.text} className={`${input} mt-1`} value={selectedId || ''} onChange={e => onSelect(e.target.value)}>
            <option value="">{t("Chọn chữ cần sửa")}</option>
            {boxes.map(b => <option key={b.id} value={b.id} title={b.text}>{b.edited ? '● ' : ''}{b.text.replace(/\n/g, ' ')}</option>)}
          </select>
        </label>
        {box && <fieldset className="space-y-3">
          <label className="block text-[11px] text-slate-500">{t("Nội dung chữ")}<textarea aria-label={t("Nội dung chữ trên slide")} className={`${input} mt-1 resize-y`} rows={2} value={draft.text || ''} onChange={e => change({ text: e.target.value })} />
          </label>
          <label className="block text-[11px] text-slate-500">{t("Font chữ")}<input aria-label={t("Font chữ")} className={`${input} mt-1`} list="slide-text-fonts" value={draft.fontFamily || ''} onChange={e => change({ fontFamily: e.target.value })} />
            <datalist id="slide-text-fonts">{[...new Set([box.style.fontFamily, ...fonts])].map(f => <option value={f} key={f} />)}</datalist>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-500">{t("Cỡ chữ (pt)")}<input aria-label={t("Cỡ chữ")} className={`${input} mt-1`} type="number" min="1" max="400" step="0.5" value={draft.fontSize ?? ''} onChange={e => change({ fontSize: Number(e.target.value) })} /></label>
            <label className="text-[11px] text-slate-500">{t("Màu chữ")}<div className="mt-1 flex gap-1"><input aria-label={t("Màu chữ")} type="color" className="h-8 w-10 shrink-0 rounded border border-slate-200 dark:border-[#2A374E] bg-transparent" value={draft.color || '#112D4E'} onChange={e => change({ color: e.target.value.toUpperCase() })} /><input aria-label={t("Mã màu chữ")} className={input} value={draft.color || ''} onChange={e => change({ color: e.target.value.toUpperCase() })} /></div></label>
          </div>
          <div className="flex items-center gap-2">
            <button aria-label={t("Chữ đậm")} aria-pressed={Boolean(draft.bold)} type="button" onClick={() => change({ bold: !draft.bold })} className={`rounded border p-2 ${draft.bold ? 'border-blue-500 bg-blue-500/15 text-blue-500' : 'border-slate-200 dark:border-[#2A374E] text-slate-500'}`}><Bold className="w-3.5 h-3.5" /></button>
            <button aria-label={t("Chữ nghiêng")} aria-pressed={Boolean(draft.italic)} type="button" onClick={() => change({ italic: !draft.italic })} className={`rounded border p-2 ${draft.italic ? 'border-blue-500 bg-blue-500/15 text-blue-500' : 'border-slate-200 dark:border-[#2A374E] text-slate-500'}`}><Italic className="w-3.5 h-3.5" /></button>
            <select aria-label={t("Căn lề chữ")} className={input} value={draft.alignment} onChange={e => change({ alignment: e.target.value as TextBoxEdit['alignment'] })}><option value="left">{t("Căn trái")}</option><option value="center">{t("Căn giữa")}</option><option value="right">{t("Căn phải")}</option></select>
          </div>
          <label className="block text-[11px] text-slate-500">{t("Độ rõ:") + " "}{Math.round((draft.opacity ?? 1) * 100)}%<input aria-label={t("Độ rõ chữ")} className="mt-1 w-full accent-blue-600" type="range" min="0" max="100" value={Math.round((draft.opacity ?? 1) * 100)} onChange={e => change({ opacity: Number(e.target.value) / 100 })} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] text-slate-500">{t("Rộng ô (px)")}<input aria-label={t("Độ rộng ô chữ")} className={`${input} mt-1`} type="number" min="1" max="10000" value={draft.width ?? ''} onChange={e => change({ width: Number(e.target.value) })} /></label>
            <label className="text-[11px] text-slate-500">{t("Cao ô (px)")}<input aria-label={t("Độ cao ô chữ")} className={`${input} mt-1`} type="number" min="1" max="10000" value={draft.height ?? ''} onChange={e => change({ height: Number(e.target.value) })} /></label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={draft.wordWrap ?? true} onChange={e => change({ wordWrap: e.target.checked })} className="accent-blue-600" />{t("Tự xuống dòng trong ô")}</label>
          {box.mixedStyle && <p className="text-[11px] text-slate-500">{t("Ô này có nhiều kiểu chữ. Thuộc tính bạn đổi sẽ áp dụng cho toàn bộ ô.")}</p>}
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span role="status" className="inline-flex items-center gap-1.5">{status === 'Đang lưu…' && <Loader2 className="w-3 h-3 animate-spin" />}{t(status)}</span>
            <button type="button" aria-label={t("Khôi phục ô chữ gốc")} disabled={!box.edited} onClick={onReset} className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#2A374E] p-1.5 disabled:opacity-40"><RotateCcw className="w-3 h-3" />{t("Về gốc")}</button>
          </div>
          {status.startsWith('Chưa lưu') && <button type="button" onClick={onRetry} className="text-xs text-blue-500">{t("Thử lưu lại")}</button>}
        </fieldset>}
      </>}
    </>}
  </section>;
}
