import { useState, type Ref } from 'react';
import { AlertCircle, Eye, EyeOff, Lock } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import './change-password.css';

export interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  autoComplete: 'current-password' | 'new-password';
  error?: string;
  /** Id of a hint element rendered by the parent; the error id is appended while there is an error. */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}

/** Password field in the sign-in look: lock icon, visible label, show/hide button, error tied to the field. */
export function PasswordInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  autoComplete,
  error,
  describedBy,
  inputRef,
}: PasswordInputProps) {
  useUiLanguage();
  const [visible, setVisible] = useState(false);
  const errorId = `${id}-error`;
  const describedIds = [describedBy, error ? errorId : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <div className="cpw-field">
      <label className="cpw-label" htmlFor={id}>
        {translateUi(label)}
      </label>
      <div className="cpw-control">
        <Lock className="cpw-lead" size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          name={id}
          className="cpw-input"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedIds}
        />
        <button
          type="button"
          className="cpw-eye"
          onClick={() => setVisible((current) => !current)}
          aria-label={translateUi(visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu')}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {error ? (
        <p id={errorId} className="cpw-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>
            <span className="cpw-sr">{translateUi('Lỗi')}: </span>
            {translateUi(error)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
