import { Check } from 'lucide-react';

export type RegisterStep = 1 | 2 | 3;

const REGISTER_STEPS: readonly { step: RegisterStep; label: string }[] = [
  { step: 1, label: 'Thông tin' },
  { step: 2, label: 'Mật khẩu' },
  { step: 3, label: 'Xác minh' },
];

interface TrialRegisterStepperProps {
  step: RegisterStep;
  /** Given while the first step can be opened again. */
  onBackToFirst?: () => void;
}

export function TrialRegisterStepper({ step, onBackToFirst }: TrialRegisterStepperProps) {
  return (
    <nav aria-label="Tiến trình tạo tài khoản dùng thử">
      <ol className="pulse-auth-stepper">
        {REGISTER_STEPS.map((item) => {
          const isCurrent = step === item.step;
          const isDone = step > item.step;
          const cell = (
            <>
              <span className="pulse-auth-stepper-num" aria-hidden="true">
                {isDone ? <Check size={12} strokeWidth={2.8} /> : item.step}
              </span>
              <span className="pulse-auth-stepper-label">{item.label}</span>
            </>
          );

          return (
            <li
              key={item.step}
              className={`pulse-auth-stepper-item${
                isCurrent ? ' pulse-auth-stepper-item--active' : ''
              }${isDone ? ' pulse-auth-stepper-item--done' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              {item.step === 1 && !isCurrent && onBackToFirst ? (
                <button type="button" className="pulse-auth-stepper-cell" onClick={onBackToFirst}>
                  {cell}
                </button>
              ) : (
                <div className="pulse-auth-stepper-cell">{cell}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
