import { Lock } from 'lucide-react';
import type { CampaignCriterion, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { applySchedulePreset, moveStart, phases, SCHEDULE_PRESETS, schedulePresetOf } from '../lib/post-assessment';
import { CriteriaEditor } from './CriteriaEditor';

interface Props {
  form: CampaignForm;
  options: FormOptions;
  /** Domains of the chosen courses with their highest level (criteria and their levels come from it). */
  courseLevels: Map<string, number>;
  locked: boolean;
  /** An opened campaign: deadlines only move later than these. */
  minDates?: { assignDueDate: string; submitDueDate: string; reviewDueDate: string };
  savedCriteria?: CampaignCriterion[];
  problem: (field: string) => string | undefined;
  onChange: (patch: Partial<CampaignForm>) => void;
  onGoToCourses: () => void;
}

const STOPS = [
  { key: 'startDate', label: 'Bắt đầu', hint: 'Trưởng phòng nhận việc' },
  { key: 'assignDueDate', label: 'Hạn giao bài', hint: 'Giao bài xong' },
  { key: 'submitDueDate', label: 'Hạn nộp bài', hint: 'Nhân viên nộp xong' },
  { key: 'reviewDueDate', label: 'Hạn chấm', hint: 'Chấm xong, công bố' },
] as const;

const PASS_CHOICES = [60, 70, 80];

/**
 * Step 3 "Thời gian & tiêu chí": the 4 days on one line (a preset fills them in one click, moving the start moves the
 * rest), then the criteria to tick and the pass mark.
 */
export function ScheduleStep({ form, options, courseLevels, locked, minDates, savedCriteria, problem, onChange, onGoToCourses }: Props) {
  const preset = schedulePresetOf(form);
  const gaps = phases(form).map((p) => p.days);
  const datesProblem = problem('dates');
  const passProblem = problem('passPercent');

  return (
    <>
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
        {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: ngày bắt đầu và ngưỡng đạt giữ nguyên, các hạn chỉ lùi được.</p>}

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

      <section className="pas-card" aria-labelledby="pas-criteria-title">
        <div className="pas-card__head">
          <h2 id="pas-criteria-title">Tiêu chí chấm</h2>
          <span className="pas-count-chip">{form.criteria.length} tiêu chí</span>
        </div>
        {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: tiêu chí giữ nguyên để mọi bộ phận chấm cùng một thước đo.</p>}
        <CriteriaEditor
          criteria={form.criteria}
          options={options}
          courseLevels={courseLevels}
          locked={locked}
          saved={savedCriteria}
          onChange={(criteria) => onChange({ criteria })}
          onGoToCourses={onGoToCourses}
        />

        <div className="pas-pass">
          <span className="pas-pass__label" id="pas-pass-label">Ngưỡng đạt</span>
          <div className="pas-presets" role="group" aria-labelledby="pas-pass-label">
            {PASS_CHOICES.map((value) => (
              <button key={value} type="button" aria-pressed={form.passPercent === value} disabled={locked} onClick={() => onChange({ passPercent: value })}>
                {value}%
              </button>
            ))}
          </div>
          <span className="pas-pass__custom">
            <label htmlFor="pas-pass" className="sr-only">Ngưỡng đạt (% điểm tổng)</label>
            <input
              id="pas-pass"
              className="pas-input"
              type="number"
              min={1}
              max={100}
              value={Number.isFinite(form.passPercent) ? form.passPercent : ''}
              disabled={locked}
              aria-invalid={Boolean(passProblem) || undefined}
              onChange={(e) => onChange({ passPercent: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
            />
            <span aria-hidden="true">% điểm tổng</span>
          </span>
          {passProblem && <span className="pas-inline-error">{passProblem}</span>}
        </div>
      </section>
    </>
  );
}
