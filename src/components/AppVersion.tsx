import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Download, Info, Loader2, RefreshCw, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { version } from '../../package.json';
import appIcon from '../../desktop/assets/icon.svg';

type UpdateStatus = {
  state: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'failed';
  version?: string;
  size?: number;
  received?: number;
  reason?: 'check' | 'integrity' | 'download' | 'launch' | 'busy';
};

interface WindowsUpdates {
  status(): Promise<UpdateStatus>;
  check(): Promise<void>;
  download(): Promise<void>;
  cancel(): Promise<void>;
  install(): Promise<void>;
  onStatus(listener: (status: UpdateStatus) => void): () => void;
  onOpen(listener: () => void): () => void;
}

declare global {
  interface Window {
    s2vDesktop?: { updates?: WindowsUpdates; setLanguage(language: 'vi' | 'en'): void };
  }
}

const releasePage = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases/latest';
const megabytes = (size = 0) => (size / 1048576).toFixed(1) + ' MB';

export function AppVersion({ beforeInstall }: { beforeInstall: () => Promise<void> }) {
  const t = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const updates = window.s2vDesktop?.updates;
  const { state, size, received, reason } = status;
  const downloading = state === 'downloading';
  const installing = preparing || state === 'installing';
  const percent = size ? Math.floor((received ?? 0) * 100 / size) : 0;

  useEffect(() => {
    document.title = `Slide to Video AI v${version}`;
    if (!updates) return;
    let initial = true;
    const unsubscribe = updates.onStatus(next => {
      initial = false;
      setStatus(next);
      setError('');
    });
    const unsubscribeMenu = updates.onOpen(() => {
      dialog.current?.showModal();
      void updates.status().then(current => {
        if (['idle', 'current', 'failed'].includes(current.state)) return updates.check();
      }).catch(() => setStatus({ state: 'failed', reason: 'check' }));
    });
    void updates.status().then(current => {
      if (initial) setStatus(current);
    }).catch(() => setStatus({ state: 'failed', reason: 'check' }));
    return () => { initial = false; unsubscribe(); unsubscribeMenu(); };
  }, [updates]);

  async function run(action: 'check' | 'download' | 'cancel' | 'install') {
    if (!updates || installing) return;
    setError('');
    try {
      if (action === 'install') {
        setPreparing(true);
        await beforeInstall();
      }
      await updates[action]();
    } catch (err) {
      setError(action === 'install' && err instanceof Error ? err.message : t("Không thể cập nhật. Hãy thử lại."));
    } finally {
      setPreparing(false);
    }
  }

  const messages = {
    check: t("Chưa kiểm tra được bản cập nhật. Kiểm tra mạng rồi thử lại."),
    download: t("Tải chưa xong. Kiểm tra mạng và dung lượng trống rồi thử lại."),
    integrity: t("Tệp tải về không khớp với bản phát hành. Hãy tải lại."),
    launch: t("Chưa mở được bộ cài. Hãy thử lại khi ứng dụng đã lưu xong."),
    busy: t("Hãy đợi ứng dụng lưu, nhập hoặc xuất video xong rồi cài lại."),
  };
  const warning = error || (reason ? messages[reason] : '');
  const available = status.version && !installing;
  return <>
    <button type="button" onClick={() => dialog.current?.showModal()}
      className={`inline-flex items-center gap-1 rounded text-xs ${available ? 'font-bold text-cyan-700 dark:text-cyan-300' : 'text-slate-600 dark:text-slate-300'}`}
      aria-label={t("Phiên bản {0} và cập nhật", version)}>
      {available ? <Download size={12} /> : <Info size={12} />} v{version}
      {available && <span> · {downloading ? `${percent}%` : state === 'ready' ? t("Cài ngay") : t("Có bản mới")}</span>}
    </button>
    <dialog ref={dialog} onCancel={event => { if (installing) event.preventDefault(); }} aria-labelledby="app-version-title"
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:border-white/10 dark:bg-[#17191d] dark:text-slate-100">
      <div className="space-y-5 p-6">
        <div className="flex items-start gap-3">
          <img src={appIcon} alt="" className="size-12" />
          <div className="flex-1">
            <h2 id="app-version-title" className="text-lg font-semibold">{t("Phiên bản và cập nhật")}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Slide to Video AI · v{version}</p>
          </div>
          <button type="button" disabled={installing} className="studio-icon" aria-label={t("Đóng cửa sổ phiên bản")} onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-white/10 dark:bg-black/20">
          {status.version && <div className="flex items-center justify-between font-semibold">
            <span>v{version} → v{status.version}</span><span className="text-xs font-normal">{megabytes(size)}</span>
          </div>}
          <div role="status" aria-live="polite" className="leading-relaxed">
            {!updates && t("Bạn đang dùng bản web. Bộ cài Windows có trên trang phát hành.")}
            {updates && state === 'idle' && t("Kiểm tra xem có bản Windows mới cho máy này.")}
            {state === 'checking' && t("Đang kiểm tra cập nhật…")}
            {state === 'current' && t("Bạn đang dùng phiên bản mới nhất.")}
            {state === 'available' && t("Có bản cập nhật mới. Bạn có thể tiếp tục làm việc trong lúc tải.")}
            {downloading && t("Đang tải bản cập nhật…")}
            {state === 'ready' && !preparing && <span className="inline-flex items-center gap-2"><CheckCircle2 className="text-emerald-500" size={18} />{t("Đã tải và xác minh bộ cài.")}</span>}
            {installing && t("Đang lưu dự án và chuẩn bị cài đặt…")}
          </div>
          {downloading && <div>
            <div role="progressbar" aria-valuenow={percent} aria-label={t("Tiến độ tải")} className="mb-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/15">
              <div className="h-full rounded-full bg-cyan-500 transition-[width]" style={{ width: percent + '%' }} />
            </div>
            <div className="flex justify-between text-xs tabular-nums"><span>{megabytes(received)} / {megabytes(size)}</span><span>{percent}%</span></div>
          </div>}
          {state === 'ready' && !preparing && <p className="text-xs leading-relaxed">{t("Ứng dụng sẽ đóng để cập nhật và mở lại sau khi cài xong.")}</p>}
          {warning && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{warning}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {!installing && <button type="button" className="studio-secondary" onClick={() => dialog.current?.close()}>{downloading ? t("Tải trong nền") : t("Đóng")}</button>}
          {updates && downloading && <button className="studio-secondary" onClick={() => void run('cancel')}>{t("Hủy tải")}</button>}
          {updates && !downloading && <button className="studio-primary" disabled={installing || state === 'checking'}
            onClick={() => void run(state === 'ready' ? 'install' : available ? 'download' : 'check')}>
            {installing || state === 'checking' ? <Loader2 className="animate-spin" size={16} /> : available ? <Download size={16} /> : <RefreshCw size={16} />}
            {state === 'ready' || installing ? t("Đóng và cài cập nhật") : available ? t("Tải bản cập nhật") : t("Kiểm tra cập nhật")}
          </button>}
          {(!updates || state === 'failed') && <a className="studio-secondary" href={releasePage} target="_blank" rel="noreferrer">{t("Trang phát hành")}<ArrowUpRight size={15} /></a>}
        </div>
      </div>
    </dialog>
  </>;
}
