import { Lock } from 'lucide-react';
import type { CampaignForm } from '@/services/post-assessment.service';
import {
  applySchedulePreset,
  moveStart,
  SCHEDULE_PRESETS,
  schedulePresetOf,
  START_IN_PAST_MESSAGE,
  startInPast,
  todayInVietnam,
} from '../lib/post-assessment';
import { DateField } from './DateField';
import { MilestoneRail } from './relay/MilestoneRail';

interface Props {
  form: CampaignForm;
  locked: boolean;
  /** An opened campaign: deadlines only move later than these. */
  minDates?: { assignDueDate: string; submitDueDate: string; reviewDueDate: string };
  problem: (field: string) => string | undefined;
  onChange: (patch: Partial<CampaignForm>) => void;
}

const STOPS = [
  { key: 'startDate', label: 'Bắt đầu' },
  { key: 'assignDueDate', label: 'Hạn giao bài' },
  { key: 'submitDueDate', label: 'Hạn nộp bài' },
  { key: 'reviewDueDate', label: 'Hạn chấm' },
] as const;

/**
 * Step 3 "Thời gian": the campaign's road with its 4 dates as handles to drag (MilestoneRail, the phases drawn to their
 * length), then the same 4 days as fields. A preset slides every handle in one click and a new start day moves the rest. The grader only says Đạt / Chưa đạt with a comment (spec
 * §22), so there is nothing else to set here. A campaign not opened yet starts today or later: the start field and handle
 * stop at today, and a draft whose saved start went by says so at once (opening refuses it).
 */
export function ScheduleStep({ form, locked, minDates, problem, onChange }: Props) {
  const preset = schedulePresetOf(form);
  const datesProblem = problem('dates');
  const today = todayInVietnam();
  const startProblem = !locked && startInPast(form, today) ? START_IN_PAST_MESSAGE : undefined;

  return (
    <section className="pas-card pas-plan-card" aria-labelledby="pas-dates-title">
      <div className="pas-card__head">
        <h2 id="pas-dates-title">Lịch của đợt</h2>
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
      {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở nên ngày bắt đầu giữ nguyên, các hạn chỉ lùi được.</p>}

      <MilestoneRail
        schedule={form}
        limits={{ startLocked: locked, min: minDates, earliestStart: locked ? undefined : today }}
        onChange={(next) => onChange(next)}
      />

      <ol className="pas-plan" aria-label="Các mốc của đợt">
        {STOPS.map((stop) => {
          const id = `pas-${stop.key}`;
          const isStart = stop.key === 'startDate';
          const min = isStart ? (locked ? undefined : today) : minDates?.[stop.key];
          return (
            <li key={stop.key} className="pas-plan__stop">
              <label htmlFor={id}>{stop.label}</label>
              <DateField
                id={id}
                value={form[stop.key]}
                min={min ?? '2000-01-01'}
                max="2100-12-31"
                disabled={locked && isStart}
                invalid={Boolean(datesProblem || (isStart && startProblem))}
                describedBy={isStart && startProblem ? 'pas-start-error' : undefined}
                onChange={(day) => onChange(isStart ? moveStart(form, day) : { [stop.key]: day })}
              />
            </li>
          );
        })}
      </ol>
      {startProblem && <p id="pas-start-error" className="pas-inline-error" role="alert">{startProblem}</p>}
      {datesProblem && <p className="pas-inline-error" role="alert">{datesProblem}</p>}
    </section>
  );
}
