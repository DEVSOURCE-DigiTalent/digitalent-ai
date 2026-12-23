import { Check } from 'lucide-react';

const STEPS = ['Nhập email', 'Mở thư', 'Mật khẩu mới'] as const;

interface ResetStepsProps {
  /** The step on screen; once the new password is saved, pass `complete` to tick all three. */
  current: 1 | 2 | 3;
  complete?: boolean;
}

/** The three steps of "Quên mật khẩu", shared by the request page and the page the emailed link opens. */
export function ResetSteps({ current, complete = false }: ResetStepsProps) {
  return (
    <nav aria-label="Các bước đặt lại mật khẩu" className="pulse-auth-reset-steps">
      <ol className="pulse-auth-stepper">
        {STEPS.map((label, index) => {
          const step = index + 1;
          const isDone = complete || step < current;
          const isCurrent = !complete && step === current;
          return (
            <li
              key={label}
              className={`pulse-auth-stepper-item${isCurrent ? ' pulse-auth-stepper-item--active' : ''}${
                isDone ? ' pulse-auth-stepper-item--done' : ''
              }`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <div className="pulse-auth-stepper-cell">
                <span className="pulse-auth-stepper-num" aria-hidden="true">
                  {isDone ? <Check size={12} strokeWidth={2.8} /> : step}
                </span>
                <span className="pulse-auth-stepper-label">{label}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
