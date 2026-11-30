import { useEffect, useRef } from 'react';
import { Send } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { progressPercent, timeLeftText, type InviteProgress } from '@/lib/trial-invite-sequence';
import { MailRoute } from './MailRoute';

/**
 * Tiến độ gửi lời mời khảo sát: số người đã gửi, phần trăm, thời gian còn lại ước tính và vòng phát thư của bưu tá
 * (MailRoute). `closing` = bước cuối sau khi mời xong (mở khảo sát với hạn nộp): tính thêm một bước, thanh chỉ chạm
 * 100% khi bước đó xong.
 */
export function InviteProgressBar({ progress, closing }: {
  progress: InviteProgress;
  closing?: 'waiting' | 'running';
}) {
  useUiLanguage();
  const ref = useRef<HTMLDivElement>(null);
  // Shown at the bottom of the page: bring it above the floating assistant / guide buttons (scroll-margin in the CSS)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, []);
  const { done, total } = progress;
  const steps = total + (closing ? 1 : 0);
  const percent = progressPercent(done, steps);
  const label = closing === 'running'
    ? translateUi('Đang mở khảo sát…')
    : translateUi(`Đang gửi lời mời · ${done}/${total} người`);
  const timeLeft = closing === 'running' ? null : timeLeftText(progress);
  const returned = (progress.outcomes ?? []).filter((outcome) => outcome === 'returned').length;

  return (
    <div
      ref={ref}
      className="trial-send-progress"
      role="progressbar"
      aria-label={translateUi('Tiến độ gửi lời mời')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${label} ${percent}%`}
    >
      <div className="trial-send-progress__head">
        <Send size={16} aria-hidden="true" />
        <span className="trial-send-progress__label">{label}</span>
        {timeLeft && <span className="trial-send-progress__eta">{translateUi(timeLeft)}</span>}
        {returned > 0 && (
          <span className="trial-send-progress__returned">{translateUi(`${returned} thư bị trả lại`)}</span>
        )}
        <strong className="trial-send-progress__pct">{percent}%</strong>
      </div>
      <MailRoute progress={progress} closing={closing} />
    </div>
  );
}
