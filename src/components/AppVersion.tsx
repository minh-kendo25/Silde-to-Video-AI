import { useTranslation } from '../i18n';
import { ArrowUpRight, Download, Info, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';

interface DesktopUpdate {
  version: string;
  url: string;
}

declare global {
  interface Window {
    s2vDesktop?: { checkForUpdates(): Promise<DesktopUpdate | null>; setLanguage?(language: 'vi' | 'en'): void };
  }
}

type UpdateStatus =
  | { state: 'idle' | 'checking' | 'current' | 'failed' }
  | { state: 'available'; update: DesktopUpdate };

const releasePage = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases';

export function AppVersion() {
  const t = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  const desktop = window.s2vDesktop;

  useEffect(() => { document.title = `Slide to Video AI v${version}`; }, []);

  async function checkForUpdates() {
    if (!desktop || status.state === 'checking') return;
    setStatus({ state: 'checking' });
    try {
      const update = await desktop.checkForUpdates();
      setStatus(update ? { state: 'available', update } : { state: 'current' });
    } catch {
      setStatus({ state: 'failed' });
    }
  }

  return <>
    <button type="button" onClick={() => dialog.current?.showModal()} className="inline-flex items-center gap-1 rounded text-xs text-slate-600 hover:text-cyan-700 dark:text-slate-300 dark:hover:text-cyan-300" aria-label={t("Phiên bản {0} và cập nhật", version)}>
      <Info size={12} aria-hidden="true" /> v{version}
    </button>
    <dialog ref={dialog} aria-labelledby="app-version-title" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:border-white/10 dark:bg-[#17191d] dark:text-slate-100">
      <div className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="text-base font-semibold" id="app-version-title">{t("Phiên bản và cập nhật")}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Slide to Video AI v{version}</p></div>
          <button type="button" className="studio-icon" aria-label={t("Đóng cửa sổ phiên bản")} onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div role="status" aria-live="polite" className="text-sm text-slate-600 dark:text-slate-300">
          {status.state === 'checking' && t("Đang kiểm tra GitHub Releases…")}
          {status.state === 'current' && t("Chưa có bộ cài Windows nào mới hơn v{0} trên GitHub.", version)}
          {status.state === 'failed' && t("Chưa đọc được GitHub Releases. Hãy thử lại hoặc mở trang phát hành để kiểm tra.")}
          {status.state === 'available' && t("Đã có bản {0}.", status.update.version)}
        </div>
        <div className="flex flex-wrap gap-2">
          {status.state === 'available' && <a className="studio-primary" href={status.update.url} target="_blank" rel="noreferrer"><Download size={16} />{" " + t("Tải bản") + " "}{status.update.version}</a>}
          {desktop && status.state !== 'available' && <button type="button" className="studio-primary disabled:opacity-60" disabled={status.state === 'checking'} onClick={() => void checkForUpdates()}><RefreshCw size={16} className={status.state === 'checking' ? 'animate-spin' : ''} />{" " + t("Kiểm tra cập nhật")}</button>}
          <a className="studio-secondary" href={releasePage} target="_blank" rel="noreferrer">{t("Trang phát hành") + " "}<ArrowUpRight size={15} /></a>
        </div>
      </div>
    </dialog>
  </>;
}
