import type { KeyboardEvent } from 'react';
import { CalendarDays } from 'lucide-react';
import { addDays, formatDay, weekdayOf } from '../lib/post-assessment';

interface Props {
  id: string;
  value: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onChange: (day: string) => void;
}

const KEEP_KEYS = new Set(['Tab', 'Escape']);

/**
 * A day picker that always reads dd/MM/yyyy with the weekday, whatever the browser's language: the native date input
 * keeps the calendar, the label and the value (yyyy-MM-dd), but its own text is hidden under the Vietnamese one.
 * Typing into its hidden segments would follow the browser's order, so keys are taken over: ↑ / ↓ move a day
 * (Shift: a week), Enter or Space opens the calendar.
 */
export function DateField({ id, value, min, max, disabled, invalid, describedBy, onChange }: Props) {
  const pick = (day: string) => {
    if (!day || day.length > 10) return; // cleared, or a year of five digits
    if (min && day < min) return;
    if (max && day > max) return;
    onChange(day);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (KEEP_KEYS.has(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (!value) return;
      const step = (event.shiftKey ? 7 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
      const next = addDays(value, step);
      // a value already below the minimum (a draft's start that went by) climbs straight to it
      pick(min && step > 0 && next < min ? min : next);
    } else if (event.key === 'Enter' || event.key === ' ') {
      openPicker(event.currentTarget);
    }
  };

  return (
    <span className={`pas-date${disabled ? ' is-disabled' : ''}${invalid ? ' is-invalid' : ''}`}>
      <span className="pas-date__face" aria-hidden="true">
        <span className="pas-date__day">{value ? formatDay(value) : 'Chọn ngày'}</span>
        {value && <span className="pas-date__weekday">{weekdayOf(value)}</span>}
        <CalendarDays size={16} className="pas-date__icon" />
      </span>
      <input
        id={id}
        className="pas-date__native"
        type="date"
        required
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-description={value ? `${weekdayOf(value)}, ${formatDay(value)}` : undefined}
        onKeyDown={onKeyDown}
        onClick={(event) => openPicker(event.currentTarget)}
        onChange={(event) => pick(event.target.value)}
      />
    </span>
  );
}

function openPicker(input: HTMLInputElement) {
  if (input.disabled || typeof input.showPicker !== 'function') return;
  try {
    input.showPicker();
  } catch {
    // the browser refuses without a user gesture; its own calendar button still works
  }
}
