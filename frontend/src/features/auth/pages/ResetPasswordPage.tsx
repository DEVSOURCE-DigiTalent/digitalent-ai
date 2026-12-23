import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock, LogIn, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PulseAuthLayout } from '@/features/public/pulse-landing/PulseAuthLayout';
import { passwordService } from '@/services/password.service';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import { ResetSteps } from '../components/ResetSteps';
import { passwordSchema } from '../validation';
import '../forgot-password.css';

const resetSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string().min(1, 'Nhập lại mật khẩu mới.') })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Hai lần nhập chưa khớp nhau.',
  });

type ResetForm = z.infer<typeof resetSchema>;

const INVALID_LINK = 'EXPIRED_OR_INVALID_TOKEN';

interface ApiFailure {
  response?: { data?: { message?: string; errors?: { message?: string }[] } };
}

function failureOf(error: unknown): { text: string; invalidLink: boolean } {
  const response = (error as ApiFailure)?.response;
  if (!response) return { text: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.', invalidLink: false };
  const codes = response.data?.errors?.map((item) => item.message) ?? [];
  return {
    text: response.data?.message ?? 'Chưa lưu được mật khẩu. Thử lại sau ít phút.',
    invalidLink: codes.includes(INVALID_LINK),
  };
}

interface PasswordFieldProps {
  id: 'password' | 'confirmPassword';
  label: string;
  placeholder: string;
  error?: string;
  registration: UseFormRegisterReturn;
  /** Shown under the field: the strength meter, or whether the two entries match. */
  footer?: ReactNode;
}

function PasswordField({ id, label, placeholder, error, registration, footer }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const errorId = `${id}-error`;
  return (
    <div className="pulse-auth-input-group">
      <label htmlFor={id} className="pulse-auth-label">
        {label}
      </label>
      <div className="pulse-auth-field-control">
        <Lock size={17} className="pulse-auth-lead-icon" aria-hidden="true" />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="pulse-auth-native-input"
          {...registration}
        />
        <button
          type="button"
          className="pulse-auth-trailing-button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="pulse-auth-error-text">
          {error}
        </p>
      )}
      {footer}
    </div>
  );
}

/** A link that is no longer usable: say why and offer a new one, nothing else. */
function InvalidLink() {
  return (
    <div className="pulse-auth-reset-state" role="alert">
      <span className="pulse-auth-reset-state-icon pulse-auth-reset-state-icon--warn" aria-hidden="true">
        <KeyRound size={22} strokeWidth={2.2} />
      </span>
      <p className="pulse-auth-reset-state-title">Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.</p>
      <p className="pulse-auth-reset-lead">
        Mỗi liên kết dùng được một lần, trong 30 phút. Nếu bạn đã gửi lại, chỉ liên kết trong thư mới nhất còn dùng được.
      </p>
      <Link to="/forgot-password" className="pulse-auth-submit-btn pulse-auth-reset-open">
        <span>Yêu cầu liên kết mới</span>
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
      <p className="pulse-auth-switch-prompt">
        <Link to="/login" className="pulse-auth-switch-link pulse-auth-reset-back">
          <ArrowLeft size={14} aria-hidden="true" />
          Quay lại đăng nhập
        </Link>
      </p>
    </div>
  );
}

function PasswordSaved() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className="pulse-auth-reset-state pulse-auth-reset-sent" role="status">
      <span className="pulse-auth-reset-state-icon pulse-auth-reset-envelope-icon" aria-hidden="true">
        <ShieldCheck size={22} strokeWidth={2.2} />
      </span>
      <p className="pulse-auth-reset-state-title">Mật khẩu mới đã được lưu.</p>
      <p className="pulse-auth-reset-lead">
        Các thiết bị đang đăng nhập bằng mật khẩu cũ đã bị đăng xuất. Đăng nhập lại bằng mật khẩu mới.
      </p>
      <Link to="/login" replace className="pulse-auth-submit-btn pulse-auth-reset-open">
        <LogIn size={17} aria-hidden="true" />
        <span>Đến trang đăng nhập</span>
      </Link>
    </div>
  );
}

/** AUTH-06 (2/2): the page the emailed link opens; sets the new password. */
export function ResetPasswordPage() {
  const { token = '' } = useParams();
  const [saved, setSaved] = useState(false);

  const validity = useQuery({
    queryKey: ['reset-token', token],
    queryFn: async () => (await passwordService.checkResetToken(token)).data,
    retry: false,
    // The link is checked once: a refetch would fail right after the password is saved.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const reset = useMutation({
    mutationFn: async (password: string) => passwordService.resetPassword(token, password),
    onSuccess: () => setSaved(true),
  });

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<ResetForm>({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirmPassword: '' } });
  const password = useWatch({ control, name: 'password' }) ?? '';
  const confirm = useWatch({ control, name: 'confirmPassword' }) ?? '';

  const failure = reset.error ? failureOf(reset.error) : null;
  const linkInvalid = validity.isError || failure?.invalidLink === true;

  let title = 'Tạo mật khẩu mới';
  let subtitle = 'Đặt mật khẩu bạn sẽ dùng để đăng nhập DigiTalent AI từ bây giờ.';
  if (saved) {
    title = 'Đã đổi mật khẩu';
    subtitle = 'Bạn có thể đăng nhập ngay bằng mật khẩu mới.';
  } else if (linkInvalid) {
    title = 'Liên kết không dùng được';
    subtitle = 'Gửi yêu cầu mới để nhận liên kết khác qua email.';
  }

  return (
    <PulseAuthLayout mode="login" title={title} subtitle={subtitle}>
      <div className="pulse-auth-form-wrapper">
        <ResetSteps current={3} complete={saved} />

        {saved && <PasswordSaved />}

        {!saved && linkInvalid && <InvalidLink />}

        {!saved && !linkInvalid && validity.isPending && (
          <div className="pulse-auth-reset-checking" role="status">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" />
            <span>Đang kiểm tra liên kết…</span>
          </div>
        )}

        {!saved && !linkInvalid && validity.isSuccess && (
          <form
            onSubmit={handleSubmit(({ password: value }) => reset.mutate(value))}
            noValidate
            className="pulse-auth-fields-stack"
          >
            {failure && (
              <div role="alert" className="pulse-auth-banner pulse-auth-banner--error">
                <ShieldAlert size={16} aria-hidden="true" />
                <span>{failure.text}</span>
              </div>
            )}

            <PasswordField
              id="password"
              label="Mật khẩu mới"
              placeholder="Ít nhất 8 ký tự"
              error={errors.password?.message}
              registration={register('password')}
              footer={<PasswordStrengthMeter password={password} />}
            />
            <PasswordField
              id="confirmPassword"
              label="Nhập lại mật khẩu mới"
              placeholder="Gõ lại đúng mật khẩu trên"
              error={errors.confirmPassword?.message}
              registration={register('confirmPassword')}
              footer={
                !errors.confirmPassword && confirm.length > 0 && confirm === password ? (
                  <span className="pulse-auth-password-status pulse-auth-password-status--ok">Mật khẩu khớp.</span>
                ) : null
              }
            />

            <button type="submit" disabled={reset.isPending} className="pulse-auth-submit-btn">
              {reset.isPending ? (
                <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck size={17} aria-hidden="true" />
              )}
              <span>{reset.isPending ? 'Đang lưu mật khẩu…' : 'Lưu mật khẩu mới'}</span>
            </button>

            <p className="pulse-auth-switch-prompt">
              Đã nhớ ra mật khẩu?{' '}
              <Link to="/login" className="pulse-auth-switch-link">
                Đăng nhập
              </Link>
            </p>
          </form>
        )}
      </div>
    </PulseAuthLayout>
  );
}
