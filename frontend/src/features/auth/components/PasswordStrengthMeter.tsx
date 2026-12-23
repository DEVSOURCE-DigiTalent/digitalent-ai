import { Check, X } from 'lucide-react';
import { PASSWORD_MAX_BYTES, passwordStrength, utf8Bytes } from '@/lib/password-policy';
import '../password-strength.css';

interface PasswordStrengthMeterProps {
  password: string;
  /** The account email, when known: the password may not be the email, and its name part makes it easy to guess. */
  email?: string;
  id?: string;
}

interface Chip {
  label: string;
  met: boolean;
  /** A rule the password breaks right now (only for the required group). */
  broken?: boolean;
}

function ChipList({ label, chips }: { label: string; chips: Chip[] }) {
  return (
    <div className="pulse-auth-pwd-group">
      <span className="pulse-auth-pwd-group-label">{label}</span>
      <ul className="pulse-auth-pwd-rules" aria-label={label}>
        {chips.map((chip) => {
          let modifier = '';
          if (chip.met) modifier = ' pulse-auth-pwd-rule--met';
          else if (chip.broken) modifier = ' pulse-auth-pwd-rule--bad';
          return (
            <li key={chip.label} className={`pulse-auth-pwd-rule${modifier}`}>
              {chip.met && <Check size={11} strokeWidth={2.8} aria-hidden="true" />}
              {!chip.met && chip.broken && <X size={11} strokeWidth={2.8} aria-hidden="true" />}
              {!chip.met && !chip.broken && <span className="pulse-auth-pwd-rule-dot" aria-hidden="true" />}
              <span>{chip.label}</span>
              <span className="sr-only">{chip.met ? ': đã có' : ': chưa có'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Shown under a new password field (trial sign-up, invitation, reset). "Bắt buộc" are the server's rules and
 * decide whether the password is accepted; "Nên có" only raises the strength and never blocks.
 */
export function PasswordStrengthMeter({ password, email, id }: PasswordStrengthMeterProps) {
  const strength = passwordStrength(password, { email });
  const typed = password.length > 0;
  const lengthOk = typed && !strength.issues.includes('LENGTH');
  const commonOk = typed && !strength.issues.includes('COMMON');
  // A password too long breaks the same rule as a short one: name the limit it actually crossed.
  const tooLong = utf8Bytes(password) > PASSWORD_MAX_BYTES;

  const required: Chip[] = [
    { label: tooLong ? 'Không quá 72 byte' : 'Từ 8 ký tự', met: lengthOk, broken: typed && !lengthOk },
    { label: 'Không phổ biến', met: commonOk, broken: typed && !commonOk },
  ];
  const advised: Chip[] = [
    { label: 'Chữ hoa và thường', met: strength.advice.mixedCase },
    { label: 'Chữ số', met: strength.advice.digit },
    { label: 'Ký tự đặc biệt', met: strength.advice.symbol },
    { label: 'Từ 12 ký tự', met: strength.advice.long },
  ];

  return (
    <div className="pulse-auth-pwd-meter" id={id}>
      <div className="pulse-auth-pwd-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            className={`pulse-auth-pwd-bar${strength.score >= bar ? ` pulse-auth-pwd-bar--${strength.tone}` : ''}`}
          />
        ))}
      </div>

      <div className="pulse-auth-pwd-header" aria-live="polite">
        <span className="pulse-auth-pwd-label">
          Độ mạnh:{' '}
          <strong className={`pulse-auth-pwd-badge pulse-auth-pwd-badge--${strength.tone}`}>{strength.label}</strong>
        </span>
        <span className={`pulse-auth-pwd-hint${strength.tone === 'weak' ? ' pulse-auth-pwd-hint--warn' : ''}`}>
          {strength.hint}
        </span>
      </div>

      <ChipList label="Bắt buộc" chips={required} />
      <ChipList label="Nên có" chips={advised} />
    </div>
  );
}
