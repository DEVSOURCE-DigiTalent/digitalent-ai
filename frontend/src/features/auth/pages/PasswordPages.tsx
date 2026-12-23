import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { AuthShell } from '../components/AuthShell';
import { DARK_PRIMARY_BUTTON } from '../../public/components/FormControls';
import { passwordService } from '@/services/password.service';

function errorMessage(error: unknown): string {
  const response = (error as { response?: { data?: { message?: string } } })?.response;
  return response?.data?.message ?? (error instanceof Error ? error.message : 'Có lỗi xảy ra. Vui lòng thử lại.');
}

/** AUTH-07: opened from the verification email; confirms the address. */
export function VerifyEmailPage() {
  useUiLanguage();
  const { token = '' } = useParams();
  const verify = useMutation({ mutationFn: async () => passwordService.verifyEmail(token) });
  const { mutate } = verify;

  useEffect(() => {
    mutate();
  }, [mutate]);

  return (
    <AuthShell
      portal="individual"
      eyebrow="Xác thực tài khoản"
      title="Xác minh địa chỉ email"
      subtitle="Kích hoạt quyền truy cập đầy đủ vào nền tảng DigiTalent AI."
    >
      <div className="space-y-6 text-center py-4" role="status">
        {(verify.isPending || verify.isIdle) && (
          <div className="flex flex-col items-center justify-center py-8 space-y-3">
            <Loader2 className="size-8 animate-spin text-[#F5CA65]" />
            <p className="text-xs text-stone-400">Đang xác thực liên kết email của bạn…</p>
          </div>
        )}

        {verify.isSuccess && (
          <>
            <div className="grid size-14 place-items-center mx-auto rounded-full bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/30">
              <CheckCircle2 className="size-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-cream">{translateUi("Email của bạn đã được xác minh thành công!")}</h2>
              <p className="text-xs text-stone-300">
                Tài khoản đã sẵn sàng. Bạn có thể đăng nhập ngay để bắt đầu hành trình học tập.
              </p>
            </div>
            <Link to="/login" className={`${DARK_PRIMARY_BUTTON} w-full py-3`}>
              Đến trang đăng nhập
            </Link>
          </>
        )}

        {verify.isError && (
          <>
            <div className="grid size-14 place-items-center mx-auto rounded-full bg-red-500/10 text-red-400 ring-1 ring-red-500/30">
              <AlertCircle className="size-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-medium text-cream">Xác thực không thành công</h2>
              <p className="text-xs text-rose-400">
                {errorMessage(verify.error)}
              </p>
            </div>
            <Link to="/login" className={`${DARK_PRIMARY_BUTTON} w-full py-3`}>{translateUi("Quay lại đăng nhập")}</Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}
