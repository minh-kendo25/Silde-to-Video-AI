import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, FileText, Film, KeyRound, MousePointer2, Pause, Play, Plus, RotateCcw, Scissors, StickyNote } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { GuideTopic } from './GettingStarted';
import { ApiKeyField } from './AiSettingsModal';
import { ResolutionPicker } from './ExportModal';
import { ImportDropzone } from './ImportDropzone';
import { ProjectGuide } from './ProjectGuide';
import { QuickNarration } from './QuickNarration';
import appIcon from '../../desktop/assets/icon.svg';

const cues: Record<GuideTopic, string[]> = {
  notes: ['.demo-notes-tab', '.demo-notes', '.demo-save'],
  import: ['.studio-primary', '.demo-file', '.demo-imported'],
  script: ['.demo-thumbnail', '#demo-narration', '.demo-next-slide'],
  key: ['.demo-create', '.demo-project', '.demo-confirm', '.demo-copy'],
  connect: ['#demo-api-key', 'button[type=submit]', '.demo-test'],
  generate: ['.studio-inspector .studio-primary', '.demo-listen', 'nav > button:nth-child(3)'],
  timeline: ['.demo-playhead', '.demo-voice', '.demo-split'],
  export: ['.demo-quality button:nth-child(2)', '.demo-render', '.demo-download'],
};
const cueDuration = 2550;
const clickedAt = 850;
const noop = () => {};

function SampleSlide() {
  const t = useTranslation();
  return <div className="demo-slide">
    <strong>{t("Chuyến đi Đà Lạt")}</strong>
    <span>{t("Ngày đầu tiên")}</span>
    <div className="demo-sun" /><div className="demo-hills" />
  </div>;
}

function DemoContent({ topic, elapsed }: { topic: GuideTopic; elapsed: number }) {
  const t = useTranslation();
  const done = (i: number) => elapsed >= i * cueDuration + clickedAt;
  const sample = t("Chào mọi người! Hôm nay chúng ta sẽ cùng khám phá Đà Lạt.");
  const typing = Math.max(0, Math.floor((elapsed - cueDuration - clickedAt) / 27));
  const script = sample.slice(0, typing);
  const generating = topic === 'generate';
  switch (topic) {
    case 'notes':
      return <div className="demo-window demo-document">
        <div className="demo-bar"><FileText size={18} className="text-orange-400" />DaLat.pptx
          <span className="demo-save ml-auto">{done(2) ? <Check size={16} /> : 'Ctrl + S'}</span>
        </div>
        <div className="p-4"><SampleSlide /></div>
        <div className="demo-notes">
          <strong>Speaker Notes</strong>
          <p>{script || t("Bấm để thêm ghi chú")}</p>
        </div>
        <div className="flex items-center justify-end px-4 py-2"><span className="demo-notes-tab"><StickyNote size={15} /> Notes</span></div>
      </div>;
    case 'import':
      return <div className="demo-window demo-import">
        <ImportDropzone projects={[]} onImported={noop} onDeleteProject={noop} onSelectProject={noop} />
        <div className={`demo-float demo-file ${done(0) ? 'is-visible' : ''}`}><FileText size={20} /> DaLat.pptx
          <span className="demo-imported ml-auto">{done(1) ? <Check size={18} /> : t("Mở")}</span>
        </div>
      </div>;
    case 'script':
    case 'generate':
      return <div className="demo-window demo-editor">
        <div className="demo-bar"><img src={appIcon} width="23" alt="" />Slide to Video AI</div>
        {generating && <ProjectGuide slideCount={2} readyVoices={done(0) ? 1 : 0} hasPreviewed={done(2)} exported={false}
          previewing={done(2)} onImport={noop} onNarrate={noop} onPreview={noop} onExport={noop} />}
        <div className="flex items-stretch">
          <div className="demo-thumbs">
            <div className="demo-thumbnail"><SampleSlide /><span>01</span></div>
            <div className="demo-next-slide"><SampleSlide /><span>02</span></div>
          </div>
          <QuickNarration projectId="demo" slideNumber={1} notesId="demo-narration"
            slide={{ id: 'demo', title: '', index: 1, notes: generating ? sample : script, originalNotes: '', imageFile: '', imageUpdatedAt: 0,
              useCustomVoice: false, audioStatus: generating && done(0) ? 'ready' : 'idle' }}
            generating={false} batchActive={false} pendingCount={0} aiConnected={generating}
            onConnect={noop} onChangeNotes={noop} onGenerateRemaining={noop} onGenerateSlide={noop} />
        </div>
        {generating && <div className={`demo-listen demo-float ${done(0) ? 'is-visible' : ''}`}>
          {done(1) ? <Pause size={18} /> : <Play size={18} />}<div className="h-1.5 flex-1 rounded bg-slate-500/30"><div className="h-full rounded bg-cyan-500" style={{ width: done(1) ? '65%' : '0%' }} /></div>00:05
        </div>}
      </div>;
    case 'key':
      return <div className="demo-window demo-keys">
        <div className="demo-bar"><KeyRound size={18} />Google AI Studio</div>
        <div className="space-y-5 p-5">
          <div className="flex items-center justify-between font-semibold">API Keys <span className="studio-primary demo-create"><Plus size={15} />Create API key</span></div>
          <div className="demo-project flex justify-between"><span>Google Cloud project</span><strong>{done(1) ? 'Video Studio' : t("Chọn dự án")}</strong><ChevronDown size={17} /></div>
          <div className="flex justify-end"><span className="studio-primary demo-confirm">Create key</span></div>
          <div className={`demo-float demo-result ${done(2) ? 'is-visible' : ''}`}>
            <KeyRound size={18} /><span>Video Studio · ••••</span>
            <span className="demo-copy studio-secondary ml-auto">{done(3) ? <Check size={15} /> : <Copy size={15} />}Copy</span>
          </div>
        </div>
      </div>;
    case 'connect':
      return <div className="demo-window">
        <div className="demo-bar"><KeyRound size={18} />{t("Kết nối AI của bạn")}</div>
        <div className="space-y-4 p-5">
          <div className="text-sm font-semibold">{t("API key cá nhân")}</div>
          <ApiKeyField preview draft={done(0) && !done(1) ? '•••• •••• •••• ••••' : ''} busy={false} setDraft={noop} />
          <div className={`demo-float demo-result ${done(1) ? 'is-visible' : ''}`}>
            <KeyRound size={16} /> Key 1 · •••• <span className="demo-test studio-secondary ml-auto">{t("Kiểm tra")}</span>
          </div>
          <div className={`demo-feedback ${done(2) ? 'is-visible' : ''}`}><Check size={16} />{t("Kết nối Gemini hợp lệ.")}</div>
        </div>
      </div>;
    case 'timeline':
      return <div className="demo-window">
        <div className="demo-bar"><Play size={15} />Timeline <span className="studio-secondary"><Scissors size={15} />{t("Tách clip")}</span></div>
        <div className="demo-track">
          <div className="mb-4 flex justify-between text-xs opacity-70"><span>00:00</span><span>00:05</span><span>00:10</span></div>
          <div className="flex gap-1"><div className="demo-visual">#01</div><div className="demo-visual">#02</div></div>
          <div className="demo-voice">slide_001.wav</div>
          <div className="demo-playhead" style={{ left: done(0) ? '43%' : '12%' }} />
          <div className={`demo-float demo-cut-menu ${done(1) && !done(2) ? 'is-visible' : ''}`}>
            <span className="demo-split">{t("Tách tại vạch thời gian")}</span>
            <span>{t("Cắt phần trước vạch")}</span><span>{t("Cắt phần sau vạch")}</span>
          </div>
          {done(2) && <div className="demo-cut" />}
        </div>
      </div>;
    case 'export':
      return <div className="demo-window">
        <div className="demo-bar"><Film size={18} />{t("Xuất Video Thuyết Trình (MP4)")}</div>
        <div className="demo-quality space-y-5 p-5">
          <ResolutionPicker advanced={false} resolution={done(0) ? '1080p' : '720p'} isExporting={false} onChange={noop} />
          <div className="flex justify-end"><span className="studio-primary demo-render"><Film size={15} />{t("Xuất MP4")}</span></div>
          <div className={`demo-float demo-result ${done(1) ? 'is-visible' : ''}`}>
            {done(2) ? <Check size={18} /> : <Download size={18} />}<span className="demo-download">{t("Tải xuống {0}", "DaLat.mp4")}</span>
          </div>
        </div>
      </div>;
  }
}

export function GuidePreview({ topic }: { topic: GuideTopic }) {
  const t = useTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const duration = cues[topic].length * cueDuration;
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [elapsed, setElapsed] = useState(reduced ? duration : 0);
  const [playing, setPlaying] = useState(!reduced);
  const [replay, setReplay] = useState(0);
  const beat = Math.min(cues[topic].length - 1, Math.floor(elapsed / cueDuration));
  const finished = elapsed >= duration;
  const dragging = topic === 'timeline' && beat === 0 && elapsed >= clickedAt;

  useEffect(() => {
    if (!playing || finished) return;
    const timer = window.setInterval(() => setElapsed(ms => Math.min(ms + 50, duration)), 50);
    return () => window.clearInterval(timer);
  }, [playing, finished, duration]);

  useLayoutEffect(() => {
    const view = stage.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      view.style.setProperty('--zoom', String(Math.min(width / 540, height / 440, 1.12)));
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  // Track the rendered controls, including changes from fonts, language and perspective.
  useLayoutEffect(() => {
    const view = stage.current!;
    const pointer = cursor.current!;
    const target = view.querySelector<HTMLElement>(cues[topic][beat]);
    if (!target || finished) return;
    target.dataset.spotlight = 'true';
    const move = () => {
      const rect = target.getBoundingClientRect();
      const bounds = view.getBoundingClientRect();
      const playhead = topic === 'timeline' && beat === 0;
      const track = target.parentElement!.getBoundingClientRect();
      const x = playhead ? track.left + track.width * (dragging ? .43 : .12) : rect.left + rect.width * .55;
      pointer.style.left = `${x - bounds.left - 4}px`;
      pointer.style.top = `${rect.top - bounds.top + (playhead ? 5 : Math.min(rect.height * 0.56, 36)) - 4}px`;
    };
    const observer = new ResizeObserver(move);
    observer.observe(view);
    observer.observe(target);
    const timer = window.setTimeout(move, beat === 0 ? 450 : 220);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      delete target.dataset.spotlight;
    };
  }, [topic, beat, replay, finished, dragging]);

  useLayoutEffect(() => {
    const animations = stage.current!.getAnimations({ subtree: true });
    for (const animation of animations) {
      if (!playing) animation.pause();
      else if (animation.playState === 'paused') animation.play();
    }
  }, [playing]);

  const restart = () => { setElapsed(0); setPlaying(true); setReplay(value => value + 1); };
  return <div className="tour-preview">
    <div className="tour-stage" ref={stage} aria-hidden="true" inert>
      <div className="tour-scale">
        <div className="tour-plane" key={replay}>
          <DemoContent topic={topic} elapsed={elapsed} />
        </div>
      </div>
      <div ref={cursor} className="tour-cursor" hidden={finished}>
        {elapsed % cueDuration >= clickedAt && <i key={beat} />}
        <MousePointer2 size={28} strokeWidth={1.7} fill="#101d38" color="white" />
      </div>
    </div>
    <div className="flex items-center gap-3 px-5 pb-4 text-white">
      <button type="button" aria-label={playing && !finished ? t("Tạm dừng") : t("Phát minh họa")}
        className="rounded-lg p-2 hover:bg-white/10" onClick={() => finished ? restart() : setPlaying(!playing)}>
        {playing && !finished ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-cyan-300" style={{ width: `${100 * elapsed / duration}%` }} /></div>
      <button type="button" className="inline-flex items-center gap-2 rounded-lg p-2 text-xs font-medium hover:bg-white/10" onClick={restart}><RotateCcw size={14} />{t("Xem lại")}</button>
    </div>
  </div>;
}
