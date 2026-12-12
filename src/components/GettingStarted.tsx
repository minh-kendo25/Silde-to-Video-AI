import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, Globe2, KeyRound, X } from 'lucide-react';
import { useLanguage, useTranslation, type InterfaceLanguage } from '../i18n';
import { GuidePreview } from './GuidePreview';
import './getting-started.css';

const topics = ['notes', 'import', 'script', 'key', 'connect', 'generate', 'timeline', 'export'] as const;
export type GuideTopic = typeof topics[number];

interface Props {
  initialTopic: GuideTopic;
  onClose: () => void;
  onConnect: () => void;
}

export function GettingStarted({ initialTopic, onClose, onConnect }: Props) {
  const t = useTranslation();
  const { language, setLanguage } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(() => topics.indexOf(initialTopic));
  const topic = topics[index];
  const last = index === topics.length - 1;
  const lessons = {
    notes: {
      title: t("Viết lời đọc trước khi nhập slide"),
      steps: [
        t("Trong PowerPoint, chọn slide rồi bấm Notes (Ghi chú) ở thanh dưới cùng."),
        t("Gõ điều bạn muốn người xem nghe vào vùng ghi chú bên dưới slide. Lặp lại cho từng slide và lưu tệp .pptx."),
        t("Ứng dụng đọc Speaker Notes. Chữ trên mặt slide chỉ dùng để trình chiếu."),
      ],
      hint: t("Dùng PDF hoặc chưa có ghi chú? Bạn có thể nhập lời ngay trong ứng dụng ở bước 3."),
    },
    import: {
      title: t("Mở bài thuyết trình"),
      steps: [
        t("Kéo tệp .pptx hoặc .pdf vào vùng nét đứt, hoặc bấm Chọn tệp PowerPoint hoặc PDF."),
        t("Đợi danh sách slide hiện bên trái. Chọn một slide để xem hình và kiểm tra lời đọc bên phải."),
        t("Khi đang mở dự án, chọn Nhập tài liệu để bắt đầu bài khác."),
      ],
      hint: t("Mỗi trang PDF sẽ trở thành một slide ảnh. Bạn viết lời cho từng trang ở bước tiếp theo."),
    },
    script: {
      title: t("Điền lời cho từng slide"),
      steps: [
        t("Chọn slide bên trái, rồi chọn Lời đọc trên thanh các bước."),
        t("Trong ô Nội dung thuyết minh, sửa Speaker Notes đã nhập hoặc dán đoạn văn bạn muốn AI đọc."),
        t("Chuyển sang slide tiếp theo và lặp lại. Slide để trống sẽ được bỏ qua khi tạo giọng hàng loạt."),
      ],
      hint: t("Thử với một câu ngắn để nghe tốc độ và cách phát âm trước khi làm cả bài."),
    },
    key: {
      title: t("Lấy Gemini API key"),
      steps: [
        t("Mở Google AI Studio, đăng nhập tài khoản Google rồi vào API Keys. Nếu đã có key, bấm biểu tượng sao chép bên cạnh key đó."),
        t("Nếu chưa có, chọn Create API key. Đặt tên, chọn dự án Google Cloud hoặc tạo dự án mới, rồi xác nhận tạo key."),
        t("Bấm Copy để sao chép toàn bộ key và quay lại Slide to Video AI."),
      ],
      hint: t("Thiếu dự án có sẵn? Vào Dashboard → Projects → Import projects, chọn dự án rồi quay lại API Keys."),
    },
    connect: {
      title: t("Dán và kiểm tra key"),
      steps: [
        t("Bấm Kết nối Gemini. Dán key vào ô Dán key từ Google AI Studio rồi bấm Lưu key."),
        t("Ở dòng key vừa lưu, bấm Kiểm tra. Nếu bị từ chối, kiểm tra lại key và quyền của dự án trong AI Studio."),
        t("Khi kết nối thành công, đóng cửa sổ để tạo giọng. Hạn mức và quyền dùng giọng đọc được kiểm tra khi tạo âm thanh."),
      ],
      hint: t("Giữ key riêng tư. Chỉ dán vào ô API key, tránh đưa key vào slide hoặc lời đọc."),
    },
    generate: {
      title: t("Tạo giọng và nghe thử"),
      steps: [
        t("Chọn slide có lời, bấm Tạo giọng cho slide này. Đợi âm thanh sẵn sàng rồi bấm phát để nghe."),
        t("Nếu sửa lời, bấm Tạo lại giọng cho slide này. Khi đã hài lòng, tạo giọng cho các slide còn thiếu."),
        t("Chọn Xem thử để kiểm tra hình và tiếng của cả bài."),
      ],
      hint: t("Khi tạo giọng, lời thuyết minh được gửi tới Gemini. Google có thể tính phí theo mức sử dụng."),
    },
    timeline: {
      title: t("Cắt một đoạn trên timeline"),
      steps: [
        t("Mở Chỉnh sửa nâng cao rồi kéo vạch xanh đến điểm cần cắt."),
        t("Nhấp phải vào clip lời đọc màu xanh lá hoặc video màu tím. Chọn Tách tại vạch thời gian."),
        t("Để bỏ đoạn giữa, tách ở cả hai đầu, nhấp phải vào đoạn giữa và chọn Xóa đoạn này."),
      ],
      hint: t("Xóa một đoạn lời đọc sẽ để lại khoảng trống để các đoạn sau vẫn khớp với hình."),
    },
    export: {
      title: t("Xuất và lưu video"),
      steps: [
        t("Bấm Xuất MP4. Chọn 720p để thử nhanh hoặc 1080p để trình chiếu."),
        t("Bấm Xuất MP4 trong cửa sổ vừa mở. Đợi đến khi quá trình hoàn tất."),
        t("Bấm Tải xuống và chọn nơi lưu tệp video. Bạn có thể mở lại dự án để sửa tiếp."),
      ],
      hint: t("Xem lại bất kỳ bước nào bằng nút Hướng dẫn ở thanh trên cùng."),
    },
  };
  const lesson = lessons[topic];

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  useEffect(() => {
    dialog.current?.querySelector('.tour-body')?.scrollTo(0, 0);
  }, [topic]);

  return <dialog ref={dialog} onCancel={onClose} aria-labelledby="tour-title"
    className="tour-dialog m-auto overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/75 backdrop:backdrop-blur-sm dark:border-white/10 dark:bg-[#191b21] dark:text-slate-100">
    <div className="flex max-h-[92dvh] flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-3 dark:border-white/10">
        <BookOpen size={20} className="text-cyan-700 dark:text-cyan-300" />
        <h2 className="mr-auto text-sm font-bold">{t("Hướng dẫn làm video")}</h2>
        <label className="flex items-center gap-1.5 text-xs font-medium">
          <Globe2 size={15} />
          <select className="bg-transparent py-1.5" aria-label={t("Ngôn ngữ giao diện")} value={language}
            onChange={event => setLanguage(event.currentTarget.value as InterfaceLanguage)}>
            <option value="vi">Tiếng Việt</option><option value="en">English</option>
          </select>
        </label>
        <button type="button" className="studio-icon" onClick={onClose} aria-label={t("Đóng hướng dẫn")}><X size={18} /></button>
      </header>
      <div className="tour-body grid min-h-0 overflow-y-auto">
        <GuidePreview key={topic + language} topic={topic} />
        <section className="flex min-w-0 flex-col gap-4 px-6 py-6">
          <div className="flex gap-1.5">
            {topics.map((entry, i) => <button type="button" key={entry} onClick={() => setIndex(i)}
              className="group flex h-5 flex-1 items-center" aria-current={index === i ? 'step' : undefined}
              title={lessons[entry].title} aria-label={lessons[entry].title}>
              <span className={`h-1 w-full rounded-full group-hover:bg-cyan-500 ${i <= index ? 'bg-cyan-500' : 'bg-slate-200 dark:bg-white/15'}`} />
            </button>)}
          </div>
          <div>
            <label className="relative mb-2 inline-flex items-center gap-1 rounded text-xs font-semibold text-cyan-800 focus-within:ring-2 focus-within:ring-cyan-500 dark:text-cyan-300">
              {t("Bước {0} / {1}", index + 1, topics.length)} <ChevronDown size={14} />
              <select aria-label={t("Chọn bước hướng dẫn")} className="absolute inset-0 w-full cursor-pointer opacity-0"
                value={index} onChange={event => setIndex(Number(event.currentTarget.value))}>
                {topics.map((entry, i) => <option key={entry} value={i}>{i + 1}. {lessons[entry].title}</option>)}
              </select>
            </label>
            <h3 id="tour-title" aria-live="polite" className="text-[23px] font-bold leading-tight tracking-tight">{lesson.title}</h3>
          </div>
          <ol className="space-y-3 text-sm leading-relaxed">
            {lesson.steps.map((step, i) => <li key={i} className="flex gap-3">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-cyan-50 text-xs font-semibold text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-200">{i + 1}</span>
              <span>{step}</span>
            </li>)}
          </ol>
          <p className="border-l-2 border-cyan-500 pl-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{lesson.hint}</p>
          {topic === 'key' && <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer"
            className="studio-secondary self-start">{t("Mở Google AI Studio")}<ArrowUpRight size={15} /></a>}
          {topic === 'connect' && <button type="button" className="studio-secondary self-start" onClick={onConnect}><KeyRound size={15} />{t("Kết nối Gemini")}</button>}
        </section>
      </div>
      <footer className="flex shrink-0 items-center gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-white/10">
        <button type="button" className="mr-auto text-xs font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={onClose}>{t("Bỏ qua hướng dẫn")}</button>
        {index > 0 && <button type="button" className="studio-secondary" onClick={() => setIndex(index - 1)}><ArrowLeft size={15} />{t("Quay lại")}</button>}
        <button type="button" className="studio-primary" onClick={() => last ? onClose() : setIndex(index + 1)}>
          {last ? t("Hoàn tất") : t("Tiếp theo")}{last ? <Check size={15} /> : <ArrowRight size={15} />}
        </button>
      </footer>
    </div>
  </dialog>;
}
