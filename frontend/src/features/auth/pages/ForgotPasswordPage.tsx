import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, Clock3, ExternalLink, Inbox, Loader2, Mail, MailCheck, RotateCw, ShieldAlert } from 'lucide-react';
import { PulseAuthLayout } from '@/features/public/pulse-landing/PulseAuthLayout';
import { passwordService } from '@/services/password.service';
import { USE_MOCK } from '@/services/mock/mock-config';
import { ResetSteps } from '../components/ResetSteps';
import { mailboxFor, RESEND_SECONDS, resendLabel } from '../forgot-password';
import '../forgot-password.css';

const forgotSchema = z.object({
  email: z.string().trim().min(1, 'Nhập email bạn dùng để đăng nhập.').pipe(z.email('Email chưa đúng định dạng.')),
});

type ForgotForm = z.infer<typeof forgotSchema>;

function requestErrorMessage(error: unknown): string {
  const response = (error as { response?: { data?: { message?: string } } })?.response;
  if (!response) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi gửi lại.';
  return response.data?.message ?? 'Chưa gửi được yêu cầu. Thử lại sau ít phút.';
}

/** Seconds left before the same address may ask again (the server ignores a second request within a minute). */
function useCountdown(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  if (startedAt === null) return 0;
  return Math.max(0, RESEND_SECONDS - Math.floor((now - startedAt) / 1000));
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * AUTH-06 (1/2): asks for the email, then tells the visitor to open their mailbox. The answer is the same whether or
 * not the address has an account, so the page never says which.
 */
export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [resent, setResent] = useState(false);
  const [debugLink, setDebugLink] = useState<string | undefined>();
  const panelRef = useRef<HTMLDivElement>(null);
  const secondsLeft = useCountdown(sentAt);

  const request = useMutation({
    mutationFn: async (email: string) => (await passwordService.requestReset(email)).data?.data,
    onSuccess: (data, email) => {
      setResent(sentTo !== null);
      setSentTo(email);
      setSentAt(Date.now());
      setDebugLink(data?.debugLink);
    },
  });

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<ForgotForm>({ resolver: zodResolver(forgotSchema) });

  // Screen readers and keyboards land on the new content once the request went through.
  useEffect(() => {
    if (sentTo !== null) panelRef.current?.focus();
  }, [sentTo]);

  const handleAnotherEmail = () => {
    setSentTo(null);
    setSentAt(null);
    setResent(false);
    setDebugLink(undefined);
    request.reset();
    window.setTimeout(() => setFocus('email'), 0);
  };

  const mailbox = sentTo ? mailboxFor(sentTo) : null;
  const errorText = request.error ? requestErrorMessage(request.error) : '';

  return (
    <PulseAuthLayout
      mode="login"
      title={sentTo ? 'Kiểm tra hộp thư' : 'Quên mật khẩu?'}
      subtitle={
        sentTo
          ? 'Mở thư từ DigiTalent AI và bấm liên kết trong thư để đặt mật khẩu mới.'
          : 'Nhập email bạn dùng để đăng nhập. Chúng tôi gửi liên kết để bạn đặt mật khẩu mới.'
      }
    >
      <div className="pulse-auth-form-wrapper">
        <ResetSteps current={sentTo ? 2 : 1} />

        {sentTo ? (
          <div ref={panelRef} tabIndex={-1} className="pulse-auth-reset-sent" role="status" aria-live="polite">
            <div className="pulse-auth-reset-envelope">
              <span className="pulse-auth-reset-envelope-icon" aria-hidden="true">
                <MailCheck size={22} strokeWidth={2.2} />
              </span>
              <div className="pulse-auth-reset-envelope-meta">
                <span className="pulse-auth-reset-envelope-label">
                  {resent ? 'Đã gửi lại tới' : 'Đã gửi tới'}
                </span>
                <strong className="pulse-auth-reset-envelope-address">{sentTo}</strong>
                {sentAt !== null && <span className="pulse-auth-reset-envelope-time">lúc {formatClock(sentAt)}</span>}
              </div>
            </div>

            <p className="pulse-auth-reset-lead">
              Nếu email này có tài khoản DigiTalent AI, thư sẽ đến trong vài phút.
            </p>

            <ul className="pulse-auth-reset-notes">
              <li>
                <Clock3 size={15} aria-hidden="true" />
                <span>Liên kết dùng được 30 phút. Gửi lại thì liên kết cũ hết hiệu lực.</span>
              </li>
              <li>
                <Inbox size={15} aria-hidden="true" />
                <span>Chưa thấy thư? Xem mục Thư rác hoặc Quảng cáo.</span>
              </li>
            </ul>

            {errorText && (
              <div role="alert" className="pulse-auth-banner pulse-auth-banner--error">
                <ShieldAlert size={16} aria-hidden="true" />
                <span>{errorText}</span>
              </div>
            )}

            {mailbox && (
              <a href={mailbox.url} target="_blank" rel="noopener noreferrer" className="pulse-auth-submit-btn pulse-auth-reset-open">
                <span>Mở {mailbox.name}</span>
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}

            <div className="pulse-auth-reset-actions">
              <button
                type="button"
                className="pulse-auth-secondary pulse-auth-reset-action"
                disabled={secondsLeft > 0 || request.isPending}
                onClick={() => request.mutate(sentTo)}
              >
                {request.isPending ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCw size={15} aria-hidden="true" />
                )}
                <span className="pulse-auth-reset-countdown">
                  {request.isPending ? 'Đang gửi lại…' : resendLabel(secondsLeft)}
                </span>
              </button>
              <button type="button" className="pulse-auth-secondary pulse-auth-reset-action" onClick={handleAnotherEmail}>
                <Mail size={15} aria-hidden="true" />
                <span>Dùng email khác</span>
              </button>
            </div>

            {USE_MOCK && debugLink?.startsWith('/') && !debugLink.startsWith('//') && (
              <p className="pulse-auth-reset-mock">
                Bản demo không gửi thư thật.{' '}
                <Link to={debugLink} className="pulse-auth-switch-link">
                  mở liên kết
                </Link>
              </p>
            )}

            <p className="pulse-auth-switch-prompt">
              <Link to="/login" className="pulse-auth-switch-link pulse-auth-reset-back">
                <ArrowLeft size={14} aria-hidden="true" />
                Quay lại đăng nhập
              </Link>
            </p>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit(({ email }) => request.mutate(email.trim()))}
            noValidate
            className="pulse-auth-fields-stack"
          >
            {errorText && (
              <div role="alert" className="pulse-auth-banner pulse-auth-banner--error">
                <ShieldAlert size={16} aria-hidden="true" />
                <span>{errorText}</span>
              </div>
            )}

            <div className="pulse-auth-input-group">
              <label htmlFor="email" className="pulse-auth-label">
                Email đăng nhập
              </label>
              <div className="pulse-auth-field-control">
                <Mail size={17} className="pulse-auth-lead-icon" aria-hidden="true" />
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="ten@doanhnghiep.vn"
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  className="pulse-auth-native-input"
                  {...register('email')}
                />
              </div>
              {errors.email?.message && (
                <p id="email-error" role="alert" className="pulse-auth-error-text">
                  {errors.email.message}
                </p>
              )}
            </div>

            <button type="submit" disabled={request.isPending} className="pulse-auth-submit-btn">
              {request.isPending ? (
                <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight size={17} aria-hidden="true" />
              )}
              <span>{request.isPending ? 'Đang gửi liên kết…' : 'Gửi liên kết đặt lại'}</span>
            </button>

            <p className="pulse-auth-switch-prompt">
              Đã nhớ mật khẩu?{' '}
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
