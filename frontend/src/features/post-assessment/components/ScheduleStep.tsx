import { Lock } from 'lucide-react';
import type { CampaignForm } from '@/services/post-assessment.service';
import { applySchedulePreset, moveStart, phases, SCHEDULE_PRESETS, schedulePresetOf } from '../lib/post-assessment';

interface Props {
  form: CampaignForm;
  locked: boolean;
  /** An opened campaign: deadlines only move later than these. */
  minDates?: { assignDueDate: string; submitDueDate: string; reviewDueDate: string };
  problem: (field: string) => string | undefined;
  onChange: (patch: Partial<CampaignForm>) => void;
}

const STOPS = [
  { key: 'startDate', label: 'Bắt đầu', hint: 'Trưởng phòng nhận việc' },
  { key: 'assignDueDate', label: 'Hạn giao bài', hint: 'Giao bài xong' },
  { key: 'submitDueDate', label: 'Hạn nộp bài', hint: 'Nhân viên nộp xong' },
  { key: 'reviewDueDate', label: 'Hạn chấm', hint: 'Chấm xong, công bố' },
] as const;

/**
 * Step 3 "Thời gian": the 4 days on one line (a preset fills them in one click, moving the start moves the rest). The
 * grader only says Đạt / Chưa đạt with a comment (spec §22), so there is nothing else to set here.
 */
export function ScheduleStep({ form, locked, minDates, problem, onChange }: Props) {
  const preset = schedulePresetOf(form);
  const gaps = phases(form).map((p) => p.days);
  const datesProblem = problem('dates');

  return (
    <section className="pas-card pas-plan-card" aria-labelledby="pas-dates-title">
      <div className="pas-card__head">
        <h2 id="pas-dates-title">Thời gian</h2>
        {!locked && (
          <div className="pas-presets" role="group" aria-label="Thời lượng gợi ý">
            {SCHEDULE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset?.id === p.id}
                title={`Giao bài trong ${p.assign} ngày, nộp sau ${p.submit} ngày, chấm xong sau ${p.review} ngày`}
                onClick={() => onChange(applySchedulePreset(form.startDate, p))}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: ngày bắt đầu giữ nguyên, các hạn chỉ lùi được.</p>}

      <ol className="pas-plan" aria-label="Các mốc của đợt">
        {STOPS.map((stop, index) => {
          const id = `pas-${stop.key}`;
          const gap = gaps[index];
          const min = stop.key === 'startDate' ? undefined : minDates?.[stop.key];
          return (
            <li key={stop.key} className="pas-plan__stop">
              <span className="pas-plan__dot" aria-hidden="true" />
              {gap !== undefined && (
                <span className={`pas-plan__gap${gap <= 0 ? ' is-bad' : ''}`}>{gap <= 0 ? 'Sai thứ tự' : `${gap} ngày`}</span>
              )}
              <label htmlFor={id}>{stop.label}</label>
              <input
                id={id}
                className="pas-input"
                type="date"
                required
                value={form[stop.key]}
                min={min ?? '2000-01-01'}
                max="2100-12-31"
                disabled={locked && stop.key === 'startDate'}
                aria-describedby={`${id}-hint`}
                aria-invalid={Boolean(datesProblem) || undefined}
                onChange={(e) => {
                  const value = e.target.value;
                  if (!value || value.length > 10) return; // cleared, or a year of five digits while typing
                  onChange(stop.key === 'startDate' ? moveStart(form, value) : { [stop.key]: value });
                }}
              />
              <small id={`${id}-hint`}>{stop.hint}</small>
            </li>
          );
        })}
      </ol>
      {datesProblem && <p className="pas-inline-error" role="alert">{datesProblem}</p>}
      {!locked && <p className="pas-hint pas-hint--after">Đổi ngày bắt đầu thì các hạn dời theo.</p>}
    </section>
  );
}
