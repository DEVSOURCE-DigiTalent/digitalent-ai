import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { z } from 'zod';
import { PulseAuthLayout } from '@/features/public/pulse-landing/PulseAuthLayout';
import { useLogin } from '@/hooks/use-auth';
import { organizationErrorMessage } from '@/lib/organization-errors';
import { ROLE_LABELS, type Role } from '@/lib/roles';
import { invitationService } from '@/services/invitation.service';
import { passwordSchema, requiredText } from '../validation';

const schema = z
  .object({
    fullName: requiredText('Họ và tên'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Nhập lại mật khẩu'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Mật khẩu nhập lại không khớp',
  });

type FormValues = z.infer<typeof schema>;

const errorMessage = (error: unknown) => organizationErrorMessage(error, 'Không thể kích hoạt tài khoản. Vui lòng thử lại.');

/** AUTH-05: an invited employee confirms the invitation, sets a password and enters the organization. */
export function ActivateInvitationPage() {
  useUiLanguage();
  const { token = '' } = useParams();
  const invitation = useQuery({
    queryKey: ['invitation', token],
    queryFn: async () => (await invitationService.getInvitation(token)).data.data!,
    retry: false,
  });

  return (
    <PulseAuthLayout
      mode="register"
      asideVariant="visual-light"
      asideImage="/images/trial/trial-sidebar-light.jpg"
      eyebrow="Lời mời từ doanh nghiệp"
      title="Tham gia không gian làm việc."
      subtitle="Xác nhận email nhận lời mời, tự đặt mật khẩu và vào đúng phòng ban, vị trí của bạn."
      asideTitle="Không gian làm việc & Học tập"
      asideText="Doanh nghiệp đã chọn vai trò và vị trí của bạn. Bạn tự đặt mật khẩu riêng để bắt đầu làm bài và học tập."
      asidePoints={[
        'Mật khẩu tối thiểu 8 ký tự, do bạn tự đặt',
        'Doanh nghiệp không lưu hoặc xem được mật khẩu của bạn',
        'Liên kết kích hoạt an toàn và sử dụng một lần duy nhất',
      ]}
      complianceText="Không gian bảo mật riêng theo doanh nghiệp"
    >

      {invitation.isLoading && <p role="status" className="pulse-auth-info">Đang kiểm tra lời mời…</p>}

      {invitation.isError && (
        <div className="pulse-auth-fields">
          <p role="alert" className="pulse-auth-error">{errorMessage(invitation.error)}</p>
          <p>{translateUi("Hãy nhờ doanh nghiệp gửi lại lời mời, hoặc đăng nhập nếu bạn đã kích hoạt.")}</p>
          <Link to="/login" className="pulse-auth-link">
            Đến trang đăng nhập
          </Link>
        </div>
      )}

      {invitation.data?.status === 'accepted' && (
        <div className="pulse-auth-fields">
          <p className="pulse-auth-info">Lời mời này đã được kích hoạt.</p>
          <Link to="/login" className="pulse-auth-link">{translateUi("Đăng nhập")}</Link>
        </div>
      )}

      {invitation.data?.status === 'pending' && (
        <ActivationForm
          token={token}
          email={invitation.data.email}
          fullName={invitation.data.fullName}
          organizationName={invitation.data.organizationName}
          roleLabel={ROLE_LABELS[invitation.data.role as Role] ?? invitation.data.role}
          departmentName={invitation.data.departmentName}
          positionName={invitation.data.positionName}
        />
      )}
    </PulseAuthLayout>
  );
}

interface ActivationFormProps {
  token: string;
  email: string;
  fullName: string;
  organizationName: string;
  roleLabel: string;
  departmentName?: string | null;
  positionName?: string | null;
}

function ActivationForm({ token, email, fullName, organizationName, roleLabel, departmentName, positionName }: ActivationFormProps) {
  useUiLanguage();
  const navigate = useNavigate();
  const login = useLogin();
  const [submitError, setSubmitError] = useState<string>();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { fullName } });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(undefined);
    let activated = false;
    try {
      await invitationService.activate({ token, fullName: values.fullName, password: values.password });
      activated = true;
      const home = await login.mutateAsync({ email, password: values.password });
      navigate(home, { replace: true });
    } catch (error) {
      if (activated) {
        navigate(`/login?email=${encodeURIComponent(email)}&verified=1`, { replace: true });
        return;
      }
      setSubmitError(errorMessage(error));
    }
  });

  return (
    <>
      <p className="pulse-auth-info">
        <strong>{organizationName}</strong> mời bạn với vai trò <strong>{translateUi(roleLabel)}</strong>
        {departmentName ? <> · Phòng ban <strong>{departmentName}</strong></> : null}
        {positionName ? <> · Vị trí <strong>{positionName}</strong></> : null}.
      </p>

      <form onSubmit={onSubmit} noValidate className="pulse-auth-fields">
        {submitError && <p role="alert" className="pulse-auth-error">{submitError}</p>}
        <div className="pulse-auth-field">
          <label htmlFor="email">{translateUi("Email nhận lời mời")}</label>
          <input id="email" type="email" value={email} readOnly />
          <span className="pulse-auth-field-hint">Địa chỉ này sẽ dùng để đăng nhập.</span>
        </div>
        <div className="pulse-auth-field">
          <label htmlFor="fullName">{translateUi("Họ và tên")}</label>
          <input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...register('fullName')} />
          {errors.fullName && <p role="alert" className="pulse-auth-inline-error">{translateUi(errors.fullName.message)}</p>}
        </div>
        <div className="pulse-auth-field">
          <label htmlFor="password">{translateUi("Mật khẩu mới")}</label>
          <div className="pulse-auth-input-wrap">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Tối thiểu 8 ký tự"
              aria-invalid={!!errors.password}
              {...register('password')}
            />
            <button
              type="button"
              className="pulse-auth-icon-button"
              aria-label={translateUi(showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu')}
              onClick={() => setShowPassword((v) => !v)}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          <span className="pulse-auth-field-hint">Từ 8 ký tự, tối đa 72 byte.</span>
          {errors.password && <p role="alert" className="pulse-auth-inline-error">{translateUi(errors.password.message)}</p>}
        </div>
        <div className="pulse-auth-field">
          <label htmlFor="confirmPassword">{translateUi("Nhập lại mật khẩu")}</label>
          <div className="pulse-auth-input-wrap">
            <input
              id="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu vừa đặt"
              aria-invalid={!!errors.confirmPassword}
              {...register('confirmPassword')}
            />
            <button
              type="button"
              className="pulse-auth-icon-button"
              aria-label={translateUi(showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu')}
              onClick={() => setShowConfirmPassword((v) => !v)}
              tabIndex={-1}
            >
              {showConfirmPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          {errors.confirmPassword && <p role="alert" className="pulse-auth-inline-error">{translateUi(errors.confirmPassword.message)}</p>}
        </div>
        <button type="submit" disabled={isSubmitting} className="pulse-auth-primary">
          {isSubmitting ? 'Đang kích hoạt…' : 'Kích hoạt và vào hệ thống'}
        </button>
      </form>
    </>
  );
}
