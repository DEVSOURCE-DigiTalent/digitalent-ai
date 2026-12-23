import { memo, useState, useRef, useEffect, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Shield, Sparkles, Users2 } from 'lucide-react';
import { TrialCompanyFields } from '@/features/experience/enterprise-trial/TrialCompanyFields';
import { TrialRegisterStepper } from '@/features/experience/enterprise-trial/TrialRegisterStepper';
import {
  EMPTY_TRIAL_COMPANY,
  firstTrialCompanyError,
  trialCompanyErrors,
  trialCompanyState,
  type TrialCompany,
  type TrialCompanyErrors,
} from '@/features/experience/enterprise-trial/trial-company';
import './pulse-auth.css';
import './Scene7RegistrationCta.css';

export interface Scene7RegistrationCtaProps {
  id?: string;
}

/** Keeps the field ids apart from the other forms of the landing page. */
const FIELD_PREFIX = 'landing-';

/** Step 1 of the trial sign-up (`/business/try`), which goes on from step 2 with what was typed here. */
function TrialCompanyPanel() {
  const navigate = useNavigate();
  const [company, setCompany] = useState<TrialCompany>(EMPTY_TRIAL_COMPANY);
  const [errors, setErrors] = useState<TrialCompanyErrors>({});

  const handleChange = (changes: Partial<TrialCompany>) => {
    setCompany((prev) => ({ ...prev, ...changes }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !(field in changes))));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = trialCompanyErrors(company);
    setErrors(found);
    const firstError = firstTrialCompanyError(found);
    if (firstError) {
      document.getElementById(FIELD_PREFIX + firstError)?.focus();
      return;
    }
    navigate('/business/try', { state: trialCompanyState(company) });
  };

  return (
    <div className="scene7-card">
      <TrialRegisterStepper step={1} />
      <div className="pulse-auth-heading-area pulse-auth-heading-area--register">
        <h3 className="pulse-auth-main-title">Thông tin doanh nghiệp</h3>
        <p className="pulse-auth-lead-subtitle">
          Điền thông tin cơ bản để mở không gian dùng thử doanh nghiệp.
        </p>
      </div>
      <form className="pulse-auth-fields" noValidate onSubmit={handleSubmit}>
        <TrialCompanyFields company={company} errors={errors} onChange={handleChange} idPrefix={FIELD_PREFIX} tone="glass" />
        <button type="submit" className="pulse-auth-primary">
          Tiếp tục <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <div className="pulse-auth-card-footer pulse-auth-card-footer--inline">
        <p>
          Đã có tài khoản? <Link to="/login">Đăng nhập</Link>
        </p>
      </div>
    </div>
  );
}

export const Scene7RegistrationCta = memo(function Scene7RegistrationCta({
  id = 'dang-ky',
}: Scene7RegistrationCtaProps) {
  const [isVideoLoaded, setIsVideoLoaded] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Play video reliably when loaded
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleCanPlay = () => {
      setIsVideoLoaded(true);
      video.play().catch(() => {});
    };

    video.addEventListener('canplay', handleCanPlay);
    if (video.readyState >= 3) {
      setIsVideoLoaded(true);
      video.play().catch(() => {});
    }

    return () => {
      video.removeEventListener('canplay', handleCanPlay);
    };
  }, []);

  return (
    <section id={id} className="scene7-section" aria-label="Khởi tạo phiên trải nghiệm doanh nghiệp">
      {/* Background Video Layer */}
      <div className="scene7-video-backdrop" aria-hidden="true">
        <video
          ref={videoRef}
          className={`scene7-bg-video ${isVideoLoaded ? 'is-ready' : ''}`}
          src="/videos/gemini_generated_video_fb562644.mp4"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
        />
        {/* Top Daylight Scrim blending smoothly from Scene 6 */}
        <div className="scene7-scrim-top" />
        {/* Bottom Dark Scrim blending smoothly into the Footer */}
        <div className="scene7-scrim-bottom" />
        {/* Atmospheric contrast layer for text readability */}
        <div className="scene7-scrim-atmosphere" />
      </div>

      <div className="scene7-container">
        {/* Dual-Wing Composition framing the center mountaintop workspace */}
        <div className="scene7-wings-grid">
          {/* Left Wing: Ghi trực tiếp lên màn hình (Direct Editorial Typography) */}
          <div className="scene7-left-wing">
            <div className="scene7-direct-content">
              <div className="scene7-badge-row">
                <span className="scene7-badge">
                  <Sparkles size={13} className="scene7-badge-icon" />
                  <span>ĐĂNG KÝ TRẢI NGHIỆM</span>
                </span>
                <span className="scene7-edition-tag">B2B ENTERPRISE</span>
              </div>

              <h2 className="scene7-direct-title">
                Khởi Tạo Phiên Trải Nghiệm Doanh Nghiệp
              </h2>

              <p className="scene7-direct-desc">
                Trải nghiệm trực tiếp ma trận đánh giá năng lực số, đối soát kết quả khảo thí và báo cáo thiếu hụt kỹ năng cho tổ chức của bạn.
              </p>

              <div className="scene7-direct-checklist">
                <div className="scene7-direct-check-item">
                  <div className="scene7-check-icon-circle">
                    <CheckCircle2 size={17} className="scene7-check-icon" />
                  </div>
                  <div className="scene7-check-content">
                    <span className="scene7-check-bold">Dùng thử đầy đủ tính năng</span> với dữ liệu mẫu chuẩn hóa
                  </div>
                </div>

                <div className="scene7-direct-check-item">
                  <div className="scene7-check-icon-circle">
                    <CheckCircle2 size={17} className="scene7-check-icon" />
                  </div>
                  <div className="scene7-check-content">
                    <span className="scene7-check-bold">Không yêu cầu thẻ tín dụng</span>, kích hoạt ngay lập tức
                  </div>
                </div>

                <div className="scene7-direct-check-item">
                  <div className="scene7-check-icon-circle">
                    <CheckCircle2 size={17} className="scene7-check-icon" />
                  </div>
                  <div className="scene7-check-content">
                    <span className="scene7-check-bold">Hỗ trợ kỹ thuật</span> và tham vấn chiến lược 1:1
                  </div>
                </div>
              </div>

              {/* Minimal Trust Indicator Badges */}
              <div className="scene7-direct-trust-row">
                <div className="scene7-direct-trust-chip">
                  <Clock size={13} className="scene7-trust-icon" />
                  <span>Kích hoạt 2 phút</span>
                </div>
                <div className="scene7-direct-trust-chip">
                  <Shield size={13} className="scene7-trust-icon" />
                  <span>Bảo mật NĐ 13/2023</span>
                </div>
                <div className="scene7-direct-trust-chip">
                  <Users2 size={13} className="scene7-trust-icon" />
                  <span>50 - 10.000+ nhân sự</span>
                </div>
              </div>
            </div>
          </div>

          {/* Center Vista Spacer: Giữ thoáng tầm nhìn bàn làm việc và màn hình DigiTalent AI */}
          <div className="scene7-center-gap" aria-hidden="true" />

          {/* Right Wing: bước 1 của trang đăng ký dùng thử */}
          <div className="scene7-right-wing">
            <TrialCompanyPanel />
          </div>
        </div>
      </div>
    </section>
  );
});
