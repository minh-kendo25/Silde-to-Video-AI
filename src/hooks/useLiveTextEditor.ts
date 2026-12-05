import { useTranslation } from '../i18n';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { EditableTextBox, ProjectData, SlideItem, TextBoxEdit } from '../types/project';
import { fetchLiveTextApi, saveLiveTextApi } from '../services/api';
import { applyTextEdit } from '../utils/textEditing';
import { snapshotLiveText } from '../utils/liveTextCanvas';

interface Session {
  key: string; projectId: string; index: number; width: number; height: number; backgroundFile: string;
  boxes: EditableTextBox[]; original: EditableTextBox[]; edits: Record<string, TextBoxEdit>;
  revision: number; saved: number; work?: Promise<void>; timer?: number;
}
const draftKey = (key: string) => `s2v-live-text:${key}`;
const valid = (boxes: EditableTextBox[]) => boxes.every(b => b.style.fontFamily.trim() && b.style.fontSize >= 1 && b.style.fontSize <= 400 && /^#[\da-f]{6}$/i.test(b.style.color) && b.bbox.w >= 1 && b.bbox.h >= 1);

export function useLiveTextEditor(project: ProjectData | null, slide: SlideItem | null, enabled: boolean, setProject: Dispatch<SetStateAction<ProjectData | null>>, stopPlayback: () => void) {
  const t = useTranslation();
  const isRaster = project?.renderEngine === 'pdf' || Boolean(slide?.visualOverride);
  const key = `${project?.id}:${slide?.index}`;
  const currentKey = useRef(key); currentKey.current = key;
  const sessions = useRef(new Map<string, Session>());
  const [boxes, setBoxes] = useState<EditableTextBox[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [backgroundFile, setBackground] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string>();
  const [status, setStatus] = useState('Đã lưu');

  const flush = useCallback(async function save(session: Session): Promise<void> {
    if (!valid(session.boxes)) return;
    if (session.timer) { clearTimeout(session.timer); session.timer = undefined; }
    while (session.saved < session.revision) {
      if (session.work) { await session.work; continue; }
      const revision = session.revision, capturedBoxes = session.boxes, edits = structuredClone(session.edits);
      if (currentKey.current === session.key) setStatus('Đang lưu…');
      session.work = (async () => {
        const snapshot = await snapshotLiveText(session.projectId, session.backgroundFile, capturedBoxes, session.width, session.height, () => session.revision === revision);
        if (!snapshot) return;
        const result = await saveLiveTextApi(session.projectId, session.index, { backgroundFile: session.backgroundFile, edits, ...snapshot });
        session.saved = revision;
        const updated = result.project.slides.find(s => s.index === session.index)!;
        setProject(prev => !prev || prev.id !== session.projectId ? prev : { ...prev, updatedAt: result.project.updatedAt, lastExportFile: undefined, lastExportAt: undefined, lastExportResolution: undefined,
          slides: prev.slides.map(s => s.index === session.index ? { ...s, imageFile: updated.imageFile, imageUpdatedAt: updated.imageUpdatedAt, sceneFile: updated.sceneFile, sceneElementCount: updated.sceneElementCount, textEdits: updated.textEdits, textEditor: updated.textEditor } : s),
        });
        if (session.saved === session.revision) { try { localStorage.removeItem(draftKey(session.key)); } catch {} }
      })();
      try { await session.work; }
      catch (error) { if (currentKey.current === session.key) setStatus(`Chưa lưu: ${error instanceof Error ? error.message : 'hãy thử lại'}`); throw error; }
      finally { session.work = undefined; }
    }
    if (currentKey.current === session.key) setStatus('Đã lưu');
  }, [setProject]);

  const schedule = useCallback((session: Session) => {
    if (session.timer) clearTimeout(session.timer);
    try { localStorage.setItem(draftKey(session.key), JSON.stringify(session.edits)); } catch {}
    if (!valid(session.boxes)) { setStatus('Hoàn tất giá trị để tự lưu'); return; }
    if (currentKey.current === session.key) setStatus('Đang lưu…');
    session.timer = window.setTimeout(() => { void flush(session).catch(() => undefined); }, 400);
  }, [flush]);

  useEffect(() => {
    setSelectedId(null); setMessage(undefined);
    const cached = sessions.current.get(key);
    setBoxes(cached?.boxes || []); setBackground(cached?.backgroundFile); setLoading(false);
    if (cached) setStatus(cached.saved === cached.revision ? 'Đã lưu' : 'Đang lưu…');
  }, [key]);

  useEffect(() => {
    if (!enabled || !project || !slide || isRaster || sessions.current.has(key)) return;
    let active = true;
    setLoading(true); setMessage(undefined);
    void fetchLiveTextApi(project.id, slide.index).then(data => {
      if (!data.backgroundFile) { if (active) setMessage(data.message || t("Slide không có textbox để chỉnh.")); return; }
      const session: Session = { key, projectId: project.id, index: slide.index, width: project.slideWidth, height: project.slideHeight, backgroundFile: data.backgroundFile, boxes: data.boxes, original: data.originalBoxes, edits: data.edits || {}, revision: 0, saved: 0 };
      try {
        const draft = localStorage.getItem(draftKey(key));
        if (draft) { session.edits = JSON.parse(draft); session.boxes = session.original.map(b => session.edits[b.id] ? applyTextEdit(b, session.edits[b.id]) : b); session.revision++; schedule(session); }
      } catch {}
      sessions.current.set(key, session);
      if (active) { setBoxes(session.boxes); setBackground(session.backgroundFile); setStatus(session.revision ? 'Đang lưu…' : 'Đã lưu'); }
    }).catch(error => { if (active) setMessage(error instanceof Error ? error.message : t("Không thể mở trình chỉnh chữ.")); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [key, enabled, isRaster, project?.id, slide?.index, schedule]);

  const onChange = useCallback((id: string, patch: TextBoxEdit) => {
    const session = sessions.current.get(currentKey.current);
    if (!session) return;
    stopPlayback();
    session.boxes = session.boxes.map(box => {
      if (box.id !== id) return box;
      const next = applyTextEdit(box, patch);
      // Keep explicit geometry in the saved edit so incremental drags and width inputs agree.
      session.edits[id] = { ...session.edits[id], ...patch, x: next.bbox.x, y: next.bbox.y, width: next.bbox.w, height: next.bbox.h };
      return next;
    });
    session.revision++; setBoxes(session.boxes); schedule(session);
  }, [schedule, stopPlayback]);

  const reset = useCallback(() => {
    const session = sessions.current.get(currentKey.current);
    if (!session || !selectedId) return;
    const original = session.original.find(b => b.id === selectedId);
    if (!original) return;
    delete session.edits[selectedId];
    session.boxes = session.boxes.map(b => b.id === selectedId ? { ...original, rasterFile: undefined } : b);
    session.revision++; setBoxes(session.boxes); schedule(session);
  }, [selectedId, schedule]);
  const flushAll = useCallback(async (skipKey?: string) => {
    for (const session of sessions.current.values()) {
      if (session.key === skipKey) continue;
      if (!valid(session.boxes)) throw new Error(t("Có ô chữ đang nhập giá trị không hợp lệ."));
      await flush(session);
    }
  }, [flush]);
  const discard = useCallback((discardKey: string) => {
    const session = sessions.current.get(discardKey);
    if (session?.timer) window.clearTimeout(session.timer);
    sessions.current.delete(discardKey);
    try { localStorage.removeItem(draftKey(discardKey)); } catch { /* Storage can be disabled. */ }
  }, []);
  const retry = useCallback(() => { const session = sessions.current.get(currentKey.current); if (session) void flush(session).catch(() => undefined); }, [flush]);
  return {
    boxes: isRaster ? [] : boxes,
    selectedId: isRaster ? null : selectedId,
    backgroundFile: isRaster ? undefined : backgroundFile,
    message: isRaster ? t("Chữ trong ảnh hoặc PDF không có ô riêng để chỉnh.") : message,
    setSelectedId, loading: !isRaster && loading, status, onChange, reset, flushAll, discard, retry,
  };
}
