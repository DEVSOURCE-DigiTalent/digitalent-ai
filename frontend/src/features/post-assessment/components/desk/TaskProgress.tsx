import { Check } from 'lucide-react';
import type { ProgressSegment } from '../../lib/head-desk';
import '../../post-assessment-desk.css';

const LABELS: ProgressSegment['label'][] = ['Soạn bài', 'Giao bài', 'Nộp bài', 'Chấm & công bố'];

/**
 * MG-15 card: the four steps as four bars side by side, each filled by its own share (`taskProgress`), a tick on a full
 * one, the step the task is at in ink, a count under each. Without segments (the task's detail still loading) the bars
 * stay empty and the counts shimmer.
 */
export function TaskProgress({ segments }: { segments?: ProgressSegment[] }) {
  if (!segments) {
    return (
      <ol className="pad-prog is-loading" aria-hidden="true">
        {LABELS.map((label) => (
          <li key={label}>
            <span className="pad-prog__label">{label}</span>
            <span className="pad-prog__track" />
            <span className="pad-prog__caption"><i /></span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="pad-prog" aria-label="Tiến độ nhiệm vụ">
      {segments.map((s) => {
        const full = s.ratio >= 1;
        const percent = Math.round(s.ratio * 100);
        return (
          <li key={s.label} aria-current={s.current ? 'step' : undefined} className={full ? 'is-full' : undefined}>
            <span className="pad-prog__label">
              {s.label}
              {full && <Check size={14} strokeWidth={2.6} aria-hidden="true" />}
            </span>
            <span className="pad-prog__track" role="progressbar" aria-label={s.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={s.caption}>
              <span style={{ width: `${percent}%` }} />
            </span>
            <span className="pad-prog__caption">{s.caption}</span>
          </li>
        );
      })}
    </ol>
  );
}
