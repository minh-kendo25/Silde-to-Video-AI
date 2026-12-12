import { useTranslation } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Eye, EyeOff, KeyRound, Loader2, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { addPersonalApiKey, fetchAiSettings, removePersonalApiKey, testPersonalApiKey, type AiKeySettings } from '../services/api';

export function ApiKeyField({ draft, setDraft, busy, field, preview = false }: {
  draft: string;
  setDraft: (value: string) => void;
  busy: boolean;
  field?: React.Ref<HTMLInputElement>;
  preview?: boolean;
}) {
  const t = useTranslation();
  const [visible, setVisible] = useState(false);
  const id = preview ? 'demo-api-key' : 'personal-api-key';
  return <>
    <label htmlFor={id} className="block text-xs font-medium">{t("Dán key từ Google AI Studio")}</label>
    <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <input ref={field} id={id} type={visible || preview ? 'text' : 'password'} autoComplete="off" spellCheck={false}
          value={draft} onChange={e => setDraft(e.target.value)} placeholder={t("Nhập API key của bạn")} className="studio-input pr-10" />
        <button type="button" aria-label={visible ? t("Ẩn key đang nhập") : t("Hiện key đang nhập")}
          className="absolute right-2 top-2 text-slate-500" onClick={() => setVisible(x => !x)}>
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      <button type="submit" disabled={!draft.trim() || busy} className="studio-primary">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{t("Lưu key")}
      </button>
    </div>
  </>;
}

export function AiSettingsModal({ onClose, onChanged, onGuide }: { onClose: () => void; onChanged: (settings: AiKeySettings) => void; onGuide: () => void }) {
  const t = useTranslation();
  const [settings, setSettings] = useState<AiKeySettings | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    let active = true;
    void fetchAiSettings().then(data => { if (active) setSettings(data); }).catch(err => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    field.current?.focus();
    return () => { active = false; previous?.focus(); };
  }, []);
  const update = (data: AiKeySettings) => { setSettings(data); onChanged(data); };
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : t("Không thực hiện được.")); } finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="api-settings-title" className="studio-modal w-full max-w-[920px] max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#17191d] text-slate-900 dark:text-slate-100 shadow-2xl" onKeyDown={e => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') { const items = dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled])'); if (!items?.length) return; const first = items[0], last = items[items.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    }}>
      <header className="sticky top-0 z-10 bg-white dark:bg-[#17191d] px-7 py-5 flex items-center justify-between border-b border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-3"><div className="p-2.5 rounded-xl bg-cyan-400/15 text-cyan-600 dark:text-cyan-300"><KeyRound size={22} /></div><div><h2 id="api-settings-title" className="text-lg font-semibold">{t("Kết nối AI của bạn")}</h2><p className="text-xs text-slate-500 mt-1">{t("Dùng Gemini API key riêng để tạo giọng đọc và hiệu ứng AI.")}</p></div></div>
        <button aria-label={t("Đóng cấu hình API key")} onClick={onClose} className="studio-icon"><X size={20} /></button>
      </header>
      <div className="grid md:grid-cols-[1.2fr_1fr]">
        <section className="p-7 space-y-5">
          <div><h3 className="text-sm font-semibold">{t("API key cá nhân")}</h3><p className="text-xs text-slate-500 leading-relaxed mt-2">{t("Lưu trên máy đang chạy tool, tách khỏi slide và video. Key đã lưu chỉ hiển thị bốn ký tự cuối.")}</p></div>
          <form onSubmit={e => { e.preventDefault(); void run(async () => { update(await addPersonalApiKey(draft)); setDraft(''); setMessage(t("Đã lưu API key. Có thể tạo voice ngay.")); }); }} className="space-y-3">
            <ApiKeyField draft={draft} setDraft={setDraft} busy={busy} field={field} />
            {settings?.source === 'environment' && <p className="text-[11px] text-slate-500">{t("Lưu key cá nhân sẽ chuyển sang dùng key bạn nhập, thay cho cấu hình .env hiện tại.")}</p>}
          </form>
          {loading ? <p role="status" className="text-xs text-slate-500">{t("Đang đọc cấu hình…")}</p> : <div className="space-y-2">
            <div className="flex justify-between text-xs"><span className="font-medium">{t("Key đang dùng (")}{settings?.count || 0})</span><span className="text-slate-500">{settings?.source === 'environment' ? t("Từ .env") : t("Cấu hình trên máy")}</span></div>
            {!settings?.count && <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-xs text-slate-500 text-center">{t("Chưa có key. Bạn vẫn có thể chỉnh slide và xuất video có audio sẵn.")}</div>}
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">{settings?.keys.map((key, index) => <div key={key.id} className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-white/10 p-3"><KeyRound size={16} className="text-cyan-600 dark:text-cyan-300" /><div className="flex-1 text-xs"><span className="font-medium">Key {index + 1}</span><p className="text-slate-500 font-mono mt-1">•••• •••• {key.suffix}</p></div><button disabled={busy} className="studio-secondary text-xs" onClick={() => void run(async () => { setMessage((await testPersonalApiKey({ id: key.id })).message); })}>{t("Kiểm tra")}</button>{settings.source === 'local' && <button aria-label={t("Xóa key {0}", index + 1)} disabled={busy} className="studio-icon text-red-500" onClick={() => void run(async () => { update(await removePersonalApiKey(key.id)); setMessage(t("Đã xóa key khỏi cấu hình trên máy.")); })}><Trash2 size={15} /></button>}</div>)}</div>
          </div>}
          {error && <p role="alert" className="rounded-lg bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-600 dark:text-red-300">{error}</p>}
          {message && <p role="status" className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex gap-2"><Check size={16} className="shrink-0" />{message}</p>}
          <p className="text-[11px] text-slate-500 flex gap-2 leading-relaxed"><ShieldCheck size={15} className="shrink-0" />{t("Không đưa key lên Git hoặc gửi key cùng gói tool. Mỗi người tạo key trong tài khoản Google của mình.")}</p>
        </section>
        <aside className="p-7 bg-slate-50 dark:bg-black/15 border-t md:border-t-0 md:border-l border-slate-200 dark:border-white/10 space-y-5">
          <div><h3 className="text-base font-semibold">{t("Lấy Gemini API key")}</h3>
            <button type="button" className="mt-2 text-sm font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-300" onClick={onGuide}>{t("Xem hướng dẫn lấy key bằng hoạt ảnh")}</button>
          </div>
          <ol className="space-y-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{[t("Mở Google AI Studio và đăng nhập tài khoản Google của bạn."), t("Vào API Keys, chọn Create API key và chọn hoặc tạo dự án theo hướng dẫn của Google."), t("Sao chép key, dán vào ô bên trái rồi chọn Lưu key."), t("Nhấn Kiểm tra, sau đó quay lại mục Voice để tạo giọng đọc.")].map((t, i) => <li key={t} className="flex gap-3"><span className="w-6 h-6 rounded-full bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 grid place-items-center shrink-0 font-semibold">{i + 1}</span><span>{t}</span></li>)}</ol>
          <a className="studio-primary justify-center w-full" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">{t("Mở Google AI Studio")}<ArrowUpRight size={16} /></a>
          <p className="text-[11px] leading-relaxed text-slate-500">{t("Model TTS, khu vực, xác minh dự án và hạn mức phụ thuộc tài khoản Google. Một số trường hợp cần bật billing. Google có thể tính phí theo mức sử dụng.")}</p>
          <a className="text-xs text-cyan-700 dark:text-cyan-300 underline underline-offset-4" href="https://aistudio.google.com/docs/api-key" target="_blank" rel="noopener noreferrer">{t("Hướng dẫn chính thức của Google")}</a>
        </aside>
      </div>
    </div>
  </div>;
}
