import { useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { useChangePassword } from '@/hooks/use-platform';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { PASSWORD_ISSUE_MESSAGES, checkNewPassword, type PasswordIssue } from '@/lib/password-policy';
import { apiErrorMessage } from '@/lib/utils';
import type { ApiResponse } from '@/types/api';
import { PasswordInput } from './PasswordInput';
import { PasswordRequirements } from './PasswordRequirements';
import './change-password.css';

export interface ChangePasswordCardProps {
  /** Login email of the account: the new password may not equal it. */
  email: string;
  onChanged?: () => void;
}

type FieldKey = 'current' | 'next' | 'confirm';
type ServerIssue = { field: 'current' | 'next'; message: string };

const MESSAGES = {
  currentMissing: 'Nhập mật khẩu hiện tại.',
  currentWrong: 'Mật khẩu hiện tại không đúng.',
  confirmMissing: 'Nhập lại mật khẩu mới.',
  confirmMismatch: 'Mật khẩu xác nhận không khớp.',
  generic: 'Không thể đổi mật khẩu.',
  saved: 'Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.',
} as const;

/** Codes the API answers with (`errors[0].message`), tied to the field they belong to. */
const SERVER_CODES: Record<string, ServerIssue> = {
  WRONG_CURRENT_PASSWORD: { field: 'current', message: MESSAGES.currentWrong },
  PASSWORD_TOO_SHORT: { field: 'next', message: PASSWORD_ISSUE_MESSAGES.LENGTH },
  PASSWORD_TOO_LONG: { field: 'next', message: PASSWORD_ISSUE_MESSAGES.LENGTH },
  PASSWORD_TOO_COMMON: { field: 'next', message: PASSWORD_ISSUE_MESSAGES.COMMON },
  PASSWORD_SAME_AS_EMAIL: { field: 'next', message: PASSWORD_ISSUE_MESSAGES.SAME_AS_EMAIL },
  PASSWORD_REUSED: { field: 'next', message: PASSWORD_ISSUE_MESSAGES.SAME_AS_CURRENT },
};

function serverIssue(error: unknown): ServerIssue | undefined {
  if (!isAxiosError<ApiResponse<unknown>>(error)) return undefined;
  const code = error.response?.data?.errors?.[0]?.message;
  return code ? SERVER_CODES[code] : undefined;
}

const NONE: Record<FieldKey, boolean> = { current: false, next: false, confirm: false };

/** The one change-password form for every portal: same rules as the server, errors under the field that caused them. */
export function ChangePasswordCard({ email, onChanged }: ChangePasswordCardProps) {
  useUiLanguage();
  const { mutateAsync, isPending } = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(NONE);
  // A field that was never typed in stays quiet when a keyboard user tabs past it; submit still checks all.
  const dirty = useRef({ ...NONE });
  const [server, setServer] = useState<ServerIssue>();
  const [banner, setBanner] = useState('');
  const [saved, setSaved] = useState(false);

  const sending = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const refs = {
    current: useRef<HTMLInputElement>(null),
    next: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };

  const issues: PasswordIssue[] = checkNewPassword(next, { email, current });
  const valid = current.length > 0 && issues.length === 0 && confirm.length > 0 && confirm === next;

  const currentError =
    server?.field === 'current' ? server.message : touched.current && !current ? MESSAGES.currentMissing : undefined;
  const nextError =
    server?.field === 'next' ? server.message : touched.next && issues.length ? PASSWORD_ISSUE_MESSAGES[issues[0]] : undefined;
  const confirmError = !touched.confirm
    ? undefined
    : !confirm
      ? MESSAGES.confirmMissing
      : confirm !== next
        ? MESSAGES.confirmMismatch
        : undefined;

  const touch = (key: FieldKey) => {
    if (dirty.current[key]) setTouched((state) => ({ ...state, [key]: true }));
  };
  const markDirty = (key: FieldKey) => {
    dirty.current[key] = true;
  };
  const edited = () => {
    setSaved(false);
    setBanner('');
  };

  function firstInvalid(): FieldKey | undefined {
    if (!current) return 'current';
    if (issues.length) return 'next';
    if (!confirm || confirm !== next) return 'confirm';
    return undefined;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || isPending) return;
    setTouched({ current: true, next: true, confirm: true });
    const invalid = firstInvalid();
    if (invalid) {
      refs[invalid].current?.focus();
      return;
    }

    sending.current = true;
    edited();
    setServer(undefined);
    try {
      await mutateAsync({ currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      setSaved(true);
      // Moving focus blurs the field that had it, which marks it touched: reset the flags after.
      headingRef.current?.focus();
      setTouched(NONE);
      dirty.current = { ...NONE };
      onChanged?.();
    } catch (error) {
      const issue = serverIssue(error);
      if (issue) {
        setServer(issue);
        refs[issue.field].current?.focus();
      } else {
        setBanner(apiErrorMessage(error, MESSAGES.generic));
      }
    } finally {
      sending.current = false;
    }
  }

  return (
    <form className="cpw-card" onSubmit={submit} noValidate aria-labelledby="cpw-title">
      <div className="cpw-head">
        <h2 id="cpw-title" ref={headingRef} tabIndex={-1}>
          {translateUi('Đổi mật khẩu')}
        </h2>
        <p>{translateUi('Các thiết bị khác sẽ bị đăng xuất. Thiết bị này giữ phiên.')}</p>
      </div>

      <div role="status" className="cpw-status">
        {saved ? (
          <p className="cpw-banner cpw-banner--ok">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>{translateUi(MESSAGES.saved)}</span>
          </p>
        ) : null}
      </div>
      {banner ? (
        <p className="cpw-banner cpw-banner--bad" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{translateUi(banner)}</span>
        </p>
      ) : null}

      <div className="cpw-fields">
        <PasswordInput
          id="cpw-current"
          label="Mật khẩu hiện tại"
          value={current}
          onChange={(value) => {
            setCurrent(value);
            markDirty('current');
            edited();
            if (server?.field === 'current') setServer(undefined);
          }}
          onBlur={() => touch('current')}
          autoComplete="current-password"
          error={currentError}
          inputRef={refs.current}
        />
        <PasswordRequirements id="cpw-rules" password={next} email={email} current={current} />
        <div className="cpw-pair">
          <PasswordInput
            id="cpw-new"
            label="Mật khẩu mới"
            value={next}
            onChange={(value) => {
              setNext(value);
              markDirty('next');
              edited();
              if (server?.field === 'next') setServer(undefined);
            }}
            onBlur={() => touch('next')}
            autoComplete="new-password"
            error={nextError}
            describedBy="cpw-rules"
            inputRef={refs.next}
          />
          <PasswordInput
            id="cpw-confirm"
            label="Nhập lại mật khẩu mới"
            value={confirm}
            onChange={(value) => {
              setConfirm(value);
              markDirty('confirm');
              edited();
            }}
            onBlur={() => touch('confirm')}
            autoComplete="new-password"
            error={confirmError}
            inputRef={refs.confirm}
          />
        </div>
      </div>

      <button type="submit" className="cpw-submit" disabled={!valid || isPending} aria-busy={isPending}>
        {isPending ? <Loader2 className="cpw-spin" size={18} aria-hidden="true" /> : null}
        {translateUi(isPending ? 'Đang lưu…' : 'Đổi mật khẩu')}
      </button>
    </form>
  );
}
