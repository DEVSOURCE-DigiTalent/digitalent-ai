import { Check } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { checkNewPassword, type PasswordIssue } from '@/lib/password-policy';
import './change-password.css';

export interface PasswordRequirementsProps {
  /** Lets a field point to the list with `aria-describedby`. */
  id?: string;
  password: string;
  email?: string;
  current?: string;
}

const RULES: ReadonlyArray<{ issue: PasswordIssue; text: string }> = [
  { issue: 'LENGTH', text: 'Từ 8 ký tự, không quá 72 byte' },
  { issue: 'COMMON', text: 'Không phải mật khẩu phổ biến' },
  { issue: 'SAME_AS_EMAIL', text: 'Không trùng email đăng nhập' },
  { issue: 'SAME_AS_CURRENT', text: 'Khác mật khẩu hiện tại' },
];

/**
 * The four rules of the shared password policy. Nothing counts as met before the first key press.
 * Not a live region: a screen reader reads it on demand instead of on every key press.
 */
export function PasswordRequirements({ id, password, email, current }: PasswordRequirementsProps) {
  useUiLanguage();
  const broken = new Set(checkNewPassword(password, { email, current }));
  const started = password.length > 0;

  return (
    <ul id={id} className="cpw-reqs" aria-label={translateUi('Yêu cầu mật khẩu')}>
      {RULES.map(({ issue, text }) => {
        const met = started && !broken.has(issue);
        return (
          <li key={issue} className="cpw-req" data-met={met}>
            <span className="cpw-req__mark" aria-hidden="true">
              {met ? <Check size={12} strokeWidth={3} /> : null}
            </span>
            <span>
              {translateUi(text)}
              <span className="cpw-sr">: {translateUi(met ? 'Đạt' : 'Chưa đạt')}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
