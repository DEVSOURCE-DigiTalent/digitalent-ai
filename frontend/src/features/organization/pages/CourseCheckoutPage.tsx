import { canonicalCourseCode, courseCodeKey, distinctCourseCodes } from '@/features/courses/course-code';
import { boughtWithCode, leavingWith, withBoughtWith } from '@/features/courses/course-bundle';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  FileCheck,
  FileText,
  Mail,
  PenTool,
  Phone,
  RotateCcw,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useCourseCatalog } from '@/hooks/use-assignments';
import { useCancelCoursePayment, useCoursePayment, useCreateCoursePayment } from '@/hooks/use-course-payments';
import { useOrganization } from '@/hooks/use-organization';
import { useCurrentUser } from '@/hooks/use-current-user';
import { PULSE_TOKENS } from '../owner-theme';
import { PayOSPaymentPanel } from '../components/checkout/PayOSPaymentPanel';
import { BUYER_FIELD_ORDER, buyerErrors, type BuyerErrors, type BuyerField } from '../lib/buyer-validation';
import type { CourseListItem } from '@/services/assignment.service';
import type { CoursePayment } from '@/services/course-payment.service';

/** The server's message of a failed request (ApiResponse), else a generic one. */
const errorMessage = (err: unknown, fallback: string) => {
  const response = (err as { response?: { data?: { message?: string } } })?.response;
  return response?.data?.message || (err instanceof Error && err.message) || fallback;
};

/** One paid course bought for the whole organization: one price, every employee may learn it. */
interface CartItem {
  course: CourseListItem;
  canonicalCode: string;
  level: number;
  price: number;
}

const coursePrice = (course: CourseListItem, level: number) => course.price || (level === 3 ? 699000 : 399000);
const levelOf = (code: string) => { const key = courseCodeKey(code); return key.endsWith('-A') ? 3 : key.endsWith('-I') ? 2 : 1; };
const isOwned = (course: CourseListItem) => levelOf(course.code) === 1 || Boolean(course.isPurchased || course.hasLicense);

export function CourseCheckoutPage() {
  useUiLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: orgData } = useOrganization();
  const currentUser = useCurrentUser((s) => s.user);
  const createPayment = useCreateCoursePayment();
  const cancelPayment = useCancelCoursePayment();

  // The payment in progress lives in the address (?payment=…): payOS sends the buyer back there, a reload keeps it.
  const paymentId = searchParams.get('payment');
  const paymentQuery = useCoursePayment(paymentId);
  const payment: CoursePayment | null = paymentQuery.data ?? null;

  const { data: coursesData, isLoading: coursesLoading } = useCourseCatalog({});

  // 1. Phân tích danh sách mã khóa học từ URL (?courses=M1-I,M2-A)
  const coursesParam = searchParams.get('courses') || searchParams.get('selected') || searchParams.get('code') || '';

  const requestedCodes = useMemo(() => {
    return distinctCourseCodes(coursesParam);
  }, [coursesParam]);

  // Giỏ hàng lưu trữ các khóa học được chọn thanh toán
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartInitialized, setCartInitialized] = useState(false);

  useEffect(() => {
    if (!coursesData?.items || cartInitialized) return;

    const picked: CourseListItem[] = [];
    const owned: string[] = [];
    const allCourses = coursesData.items;

    requestedCodes.forEach((reqCode) => {
      const match = allCourses.find((c) => courseCodeKey(c.code) === reqCode);
      if (!match) return;
      // Khóa Cơ bản miễn phí; khóa đã mua thì cả doanh nghiệp đã học được, không mua lại.
      if (levelOf(match.code) === 1) return;
      if (isOwned(match)) {
        owned.push(canonicalCourseCode(match.code));
        return;
      }
      picked.push(match);
    });

    // Không truyền mã nào: gợi ý khóa Trung cấp đầu tiên doanh nghiệp chưa mua.
    if (picked.length === 0 && owned.length === 0 && requestedCodes.length === 0) {
      const defaultCourse = allCourses.find((c) => levelOf(c.code) === 2 && !isOwned(c));
      if (defaultCourse) picked.push(defaultCourse);
    }

    // Khóa Nâng cao được mua cùng khóa Trung cấp của lĩnh vực khi doanh nghiệp chưa có khóa đó.
    const { courses, added } = withBoughtWith(picked, allCourses, isOwned);

    if (owned.length > 0) {
      toast.info(`Doanh nghiệp đã mua ${owned.join(', ')} — mọi nhân viên đều học được, không cần mua lại.`);
    }
    if (added.length > 0) {
      toast.info(translateUi(`Đã thêm kèm ${added.map((c) => canonicalCourseCode(c.code)).join(', ')}: khóa Nâng cao được mua cùng khóa Trung cấp của lĩnh vực.`));
    }
    setCartItems(courses.map((course) => {
      const level = levelOf(course.code);
      return { course, canonicalCode: canonicalCourseCode(course.code), level, price: coursePrice(course, level) };
    }));
    setCartInitialized(true);
  }, [coursesData?.items, requestedCodes, cartInitialized]);

  // 2. Thông tin pháp lý & đại diện doanh nghiệp
  const [customerInfo, setCustomerInfo] = useState({
    companyName: '',
    representativeName: '',
    roleTitle: 'Đại diện Doanh nghiệp',
    phone: '',
    email: '',
    needInvoice: true,
  });

  // Lỗi hiện dưới từng ô sau khi bấm gửi, rồi cập nhật theo lúc gõ.
  const [buyerSubmitted, setBuyerSubmitted] = useState(false);
  const buyerFieldErrors: BuyerErrors = buyerSubmitted ? buyerErrors(customerInfo) : {};
  const buyerRefs = useRef<Partial<Record<BuyerField, HTMLInputElement | null>>>({});
  const buyerInput = (field: BuyerField) => ({
    ref: (element: HTMLInputElement | null) => { buyerRefs.current[field] = element; },
    id: `checkout-${field}`,
    'aria-invalid': buyerFieldErrors[field] ? true : undefined,
    'aria-describedby': buyerFieldErrors[field] ? `checkout-${field}-error` : undefined,
  });
  const buyerError = (field: BuyerField) => buyerFieldErrors[field] && (
    <p id={`checkout-${field}-error`} role="alert" className="text-[11px] font-semibold text-red-600">{buyerFieldErrors[field]}</p>
  );

  // Tự động điền từ tài khoản hiện tại (không điền dữ liệu mẫu: thông tin này được gửi sang payOS).
  useEffect(() => {
    const phoneNumber = (currentUser as { phoneNumber?: string } | null)?.phoneNumber;
    setCustomerInfo((prev) => ({
      ...prev,
      companyName: prev.companyName || orgData?.name || currentUser?.organization?.name || '',
      representativeName: prev.representativeName || currentUser?.fullName || '',
      email: prev.email || currentUser?.email || '',
      phone: prev.phone || phoneNumber || '',
    }));
  }, [orgData, currentUser]);

  // 3. Chữ ký số online (E-Signature)
  const [signatureMode, setSignatureMode] = useState<'draw' | 'type'>('draw');
  const [typedSignature, setTypedSignature] = useState('');
  const [inkColor, setInkColor] = useState<'#0f3b82' | '#1e293b'>('#0f3b82');
  const [isSigned, setIsSigned] = useState(false);
  const [signatureDate, setSignatureDate] = useState<string>('');
  const [docHash] = useState(() => 'DT-ESIGN-' + Math.random().toString(36).substring(2, 9).toUpperCase());
  const [agreedTerms, setAgreedTerms] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Setup Canvas drawing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Retina display support
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = inkColor;
  }, [inkColor, signatureMode]);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    setHasDrawn(true);
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    setHasDrawn(false);
    setIsSigned(false);
  };

  const confirmSignature = () => {
    if (signatureMode === 'draw' && !hasDrawn) {
      toast.error('Vui lòng ký tay vào ô bên dưới.');
      return;
    }
    if (signatureMode === 'type' && !typedSignature.trim()) {
      toast.error('Vui lòng nhập họ tên để tạo chữ ký.');
      return;
    }
    setIsSigned(true);
    setSignatureDate(new Date().toLocaleString('vi-VN'));
    toast.success('Đã xác thực chữ ký số điện tử của doanh nghiệp!');
  };

  // 4. Bước: 1 hợp đồng & ký → 2 thanh toán payOS (chờ tiền về) → 3 hoàn tất (chỉ khi payOS đã báo nhận tiền).
  const step: 'form' | 'payment' | 'completed' = payment?.status === 'PAID' ? 'completed' : payment ? 'payment' : 'form';
  const isProcessing = createPayment.isPending;
  const [showAgreementModal, setShowAgreementModal] = useState(false);

  // Tính toán chi phí: mỗi khóa trả một lần cho cả doanh nghiệp
  const totalAmount = useMemo(() => cartItems.reduce((sum, item) => sum + item.price, 0), [cartItems]);
  /** The Advanced course in the order an Intermediate course is bought with. */
  const boughtFor = (code: string) => cartItems.find((other) => boughtWithCode(other.canonicalCode) === courseCodeKey(code))?.canonicalCode;

  // Bỏ khóa Trung cấp thì bỏ cả khóa Nâng cao cùng lĩnh vực đang mua kèm nó.
  const removeCartItem = (canonicalCode: string) => {
    const leaving = leavingWith(canonicalCode, cartItems.map((item) => item.canonicalCode));
    if (cartItems.length - leaving.length < 1) {
      toast.error('Cần ít nhất 1 khóa học trong đơn đăng ký.');
      return;
    }
    setCartItems((prev) => prev.filter((item) => !leaving.includes(item.canonicalCode)));
    const advanced = leaving.filter((code) => code !== canonicalCode);
    if (advanced.length > 0) {
      toast.info(translateUi(`Đã bỏ cả ${advanced.join(', ')}: khóa Nâng cao cần khóa Trung cấp cùng lĩnh vực.`));
    }
  };

  // Tiến hành xác nhận đơn hàng & chuyển sang bước thanh toán VietQR
  const handleProceedToPayment = async () => {
    if (cartItems.length === 0) {
      toast.error('Chưa có khóa học nào cần mua.');
      return;
    }
    setBuyerSubmitted(true);
    const invalid = buyerErrors(customerInfo);
    const firstInvalid = BUYER_FIELD_ORDER.find((field) => invalid[field]);
    if (firstInvalid) {
      buyerRefs.current[firstInvalid]?.focus();
      return;
    }
    if (!isSigned) {
      toast.error('Vui lòng ký online để hoàn tất hợp đồng dịch vụ đào tạo.');
      return;
    }
    if (!agreedTerms) {
      toast.error('Vui lòng đồng ý với điều khoản hợp đồng đào tạo.');
      return;
    }

    const signerNote = `[Hợp đồng điện tử: ${docHash}] Đại diện: ${customerInfo.representativeName} (${customerInfo.phone})`;
    await startPayment(cartItems.map((item) => item.course.id), signerNote);
  };

  /** One payment for the whole cart (the server adds the Intermediate course an Advanced one needs). */
  const startPayment = async (courseIds: string[], note?: string) => {
    try {
      const created = await createPayment.mutateAsync({
        courseIds,
        buyerName: customerInfo.representativeName.trim() || undefined,
        buyerEmail: customerInfo.email.trim() || undefined,
        buyerPhone: customerInfo.phone.trim() || undefined,
        note,
      });
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('payment', created.id);
        next.delete('cancelled');
        return next;
      });
      toast.success(created.status === 'PAID'
        ? translateUi('Đã mua khóa học cho doanh nghiệp.')
        : translateUi('Đã tạo mã thanh toán payOS. Quét mã VietQR để chuyển khoản.'));
    } catch (err) {
      toast.error(errorMessage(err, 'Có lỗi xảy ra khi tạo mã thanh toán.'));
    }
  };

  /** The catalog courses of a payment that the organization still does not own (to make a new code for them). */
  const unpaidCourseIds = (lines: CoursePayment['lines']) => {
    const codes = new Set(lines.map((line) => courseCodeKey(line.code)));
    return (coursesData?.items ?? [])
      .filter((course) => codes.has(courseCodeKey(course.code)) && !isOwned(course))
      .map((course) => course.id);
  };

  /** Back to the form with the payment's courses in the cart. */
  const backToForm = (lines: CoursePayment['lines']) => {
    setSearchParams(() => new URLSearchParams({ courses: lines.map((line) => line.code).join(',') }));
    setCartInitialized(false);
  };

  const handleCancelPayment = async () => {
    if (!payment) return;
    try {
      const result = await cancelPayment.mutateAsync({ id: payment.id });
      if (result.status === 'PAID') {
        toast.success(translateUi('payOS đã nhận tiền trước khi hủy: khóa học đã được mở.'));
        return;
      }
      backToForm(result.lines);
      toast.info(translateUi('Đã hủy giao dịch. Sửa đơn rồi tạo mã thanh toán mới.'));
    } catch (err) {
      toast.error(errorMessage(err, 'Chưa hủy được giao dịch.'));
    }
  };

  const handleRetryPayment = async () => {
    if (!payment) return;
    // After a reload the form holds only what the account prefilled: back to the form to complete it.
    if (Object.keys(buyerErrors(customerInfo)).length > 0) {
      backToForm(payment.lines);
      setBuyerSubmitted(true);
      toast.info(translateUi('Kiểm tra lại thông tin người đại diện rồi tạo mã thanh toán mới.'));
      return;
    }
    const ids = unpaidCourseIds(payment.lines);
    if (ids.length === 0) {
      toast.info(translateUi('Doanh nghiệp đã có các khóa này, không cần thanh toán lại.'));
      return;
    }
    await startPayment(ids, `[Hợp đồng điện tử: ${docHash}] Đại diện: ${customerInfo.representativeName} (${customerInfo.phone})`);
  };

  return (
    <div
      className="po-owner -m-4 md:-m-6 min-h-screen px-4 md:px-8 py-8"
      style={{ ...PULSE_TOKENS, background: 'radial-gradient(ellipse at 50% 0%, var(--po-soft) 0%, var(--po-canvas) 60%)' }}
    >
      <div className="mx-auto max-w-6xl">
        {/* ── Thanh điều hướng & Breadcrumb ── */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/enterprise/setup?tab=ceilings"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>{translateUi("Quay lại Khung năng lực")}</span>
          </Link>

          {/* Stepper chỉ báo tiến trình chuyên nghiệp */}
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                step === 'form'
                  ? 'bg-emerald-600 text-white font-bold shadow-xs'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              <span>1</span>
              <span>Hợp đồng & Ký online</span>
            </span>
            <span className="text-slate-300">→</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                step === 'payment'
                  ? 'bg-amber-600 text-white font-bold shadow-xs'
                  : step === 'completed'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <span>2</span>
              <span>Thanh toán VietQR</span>
            </span>
            <span className="text-slate-300">→</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                step === 'completed'
                  ? 'bg-emerald-600 text-white font-bold shadow-xs'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <span>3</span>
              <span>{translateUi("Kích hoạt phạm vi")}</span>
            </span>
          </div>
        </div>

        {/* ── Tiêu đề chính ── */}
        <header className="mb-8">
          <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] mb-1.5" style={{ color: 'var(--po-accent)' }}>
            <ShieldCheck className="size-4 text-emerald-600" />
            Hợp đồng đào tạo chuẩn hóa năng lực số · Nghị định 130/2018/NĐ-CP
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.03em] heading-gradient">
            Thanh toán & Ký kết Hợp đồng mua khóa học
          </h1>
        </header>

        {paymentId && paymentQuery.isLoading ? (
          <div className="py-24 text-center text-sm text-slate-500">{translateUi('Đang tải giao dịch…')}</div>
        ) : paymentId && !payment ? (
          <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4" role="alert">
            <p className="text-sm text-slate-700">{translateUi('Không tìm thấy giao dịch này.')}</p>
            <Link to="/enterprise/courses" className="inline-flex rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              {translateUi('Về trang Khóa học')}
            </Link>
          </div>
        ) : coursesLoading && !payment ? (
          <div className="py-24 text-center text-sm text-slate-500">Đang chuẩn bị hồ sơ hợp đồng…</div>
        ) : step === 'completed' && payment ? (
          /* ── BƯỚC 3: HOÀN TẤT THÀNH CÔNG ── */
          <div className="rounded-3xl border border-emerald-200 bg-white p-8 sm:p-12 shadow-xl text-center max-w-2xl mx-auto space-y-6 animate-in zoom-in-95 duration-300">
            <div className="mx-auto grid size-20 place-items-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50">
              <Check className="size-10 stroke-[3]" />
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-800">{translateUi("Giao dịch thành công · Bản quyền đã kích hoạt")}</span>
              <h2 className="text-2xl font-black text-slate-900">
                Ký hợp đồng & Mở rộng phạm vi năng lực thành công!
              </h2>
              <p className="text-sm text-slate-600">
                {payment.provider === 'PAYOS'
                  ? <>{translateUi('payOS đã xác nhận nhận tiền cho giao dịch ')}<b>{payment.orderCode}</b>{translateUi(' của ')}<b>{customerInfo.companyName || orgData?.name}</b>.</>
                  : translateUi('Máy chủ này chưa nối cổng thanh toán (bản demo): khóa học được mở ngay, không thu tiền.')}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left text-xs space-y-2">
              {payment.buyerName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">{translateUi('Người đại diện:')}</span>
                  <span className="font-bold text-slate-900">{payment.buyerName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">{translateUi("Khóa học đã mua:")}</span>
                <span className="font-bold text-slate-900">{payment.lines.length}{payment.reviewPendingSince
                  ? translateUi(' khóa · chờ duyệt nội dung rồi mới mở cho nhân viên')
                  : translateUi(" khóa · mọi nhân viên đều học được")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{translateUi("Đã thanh toán:")}</span>
                <span className="font-bold text-emerald-700">{(payment.paidAmount ?? payment.amount).toLocaleString('vi-VN')} ₫</span>
              </div>
              {payment.paidAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">{translateUi('Nhận tiền lúc:')}</span>
                  <span className="font-semibold text-slate-800">{new Date(payment.paidAt).toLocaleString('vi-VN')}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">{translateUi('Mã giao dịch:')}</span>
                <span className="font-mono text-slate-700 font-semibold">{payment.orderCode}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  toast.success('Đang tạo và tải hợp đồng đào tạo có chữ ký điện tử...');
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-xs"
              >
                <Download className="size-4" />
                <span>Tải hợp đồng điện tử (PDF)</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/enterprise/courses')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-md hover:brightness-105"
                style={{ background: 'var(--po-accent)' }}
              >
                <span>{translateUi("Về trang Khóa học →")}</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/enterprise/setup?tab=ceilings')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-xs"
              >
                <span>{translateUi("Xem phạm vi năng lực đã mở")}</span>
              </button>
            </div>
          </div>
        ) : step === 'payment' && payment ? (
          /* ── BƯỚC 2: THANH TOÁN QUA PAYOS (mã VietQR thật, tự cập nhật khi tiền về) ── */
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] items-start">
            <PayOSPaymentPanel
              payment={payment}
              onCancel={handleCancelPayment}
              cancelling={cancelPayment.isPending}
              onRetry={handleRetryPayment}
              retrying={createPayment.isPending}
            />

            {/* Cột phải: đơn hàng của giao dịch */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 border-b pb-3">
                <FileCheck className="size-4 text-emerald-600" />
                <span>{translateUi('Đơn hàng')} · {payment.orderCode}</span>
              </div>

              <ul className="space-y-2.5 text-xs">
                {payment.lines.map((line) => (
                  <li key={line.code} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 line-clamp-2">{translateUi(line.title)}</p>
                      {line.boughtWith && (
                        <p className="text-[10px] font-semibold text-amber-700">{translateUi(`Mua kèm ${line.boughtWith}`)}</p>
                      )}
                    </div>
                    <span className="shrink-0 font-bold text-slate-900">{line.amount.toLocaleString('vi-VN')} ₫</span>
                  </li>
                ))}
              </ul>

              <div className="flex justify-between border-t border-slate-200 pt-3 text-sm font-bold text-slate-900">
                <span>{translateUi('Tổng thanh toán')}</span>
                <span className="text-emerald-700">{payment.amount.toLocaleString('vi-VN')} ₫</span>
              </div>

              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
                {translateUi('Khóa học chỉ mở cho doanh nghiệp sau khi payOS xác nhận đã nhận đủ tiền. Có thể đóng trang này: khi tiền về, khóa vẫn được mở và bạn nhận được thông báo.')}
              </p>
            </div>
          </div>
        ) : (
          /* ── BƯỚC 1: NHẬP THÔNG TIN, KÝ ONLINE & XEM ĐƠN HÀNG ── */
          <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr] items-start">
            {/* CỘT TRÁI: FORM ĐẠI DIỆN & KÝ ONLINE */}
            <div className="space-y-6">
              {/* Thẻ 1: Thông tin đại diện doanh nghiệp */}
              <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-sm space-y-5">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                  <span className="grid size-7 place-items-center rounded-lg bg-emerald-100 text-emerald-700 font-bold text-xs">
                    1
                  </span>
                  <h2 className="text-base font-bold text-slate-900">Thông tin Đại diện Doanh nghiệp ký kết</h2>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <Building2 className="size-3.5 text-slate-400" />{translateUi("Tên đầy đủ của Doanh nghiệp / Tổ chức *")}</label>
                    <input
                      type="text"
                      value={customerInfo.companyName}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, companyName: e.target.value })}
                      placeholder={translateUi("VD: Công ty Cổ phần Công nghệ ABC")}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="checkout-representativeName" className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <User className="size-3.5 text-slate-400" />
                      Họ và tên người đại diện *
                    </label>
                    <input
                      {...buyerInput('representativeName')}
                      type="text"
                      value={customerInfo.representativeName}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, representativeName: e.target.value })}
                      placeholder={translateUi("VD: Nguyễn Hoàng")}
                      className={`w-full rounded-xl border px-3.5 py-2 text-xs font-semibold outline-none focus:ring-1 ${buyerFieldErrors.representativeName ? 'border-red-400 focus:border-red-500 focus:ring-red-500' : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600'}`}
                    />
                    {buyerError('representativeName')}
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="checkout-phone" className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <Phone className="size-3.5 text-slate-400" />
                      Số điện thoại liên hệ *
                    </label>
                    <input
                      {...buyerInput('phone')}
                      type="tel"
                      value={customerInfo.phone}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, phone: e.target.value })}
                      placeholder="VD: 0988776655"
                      className={`w-full rounded-xl border px-3.5 py-2 text-xs font-semibold outline-none focus:ring-1 ${buyerFieldErrors.phone ? 'border-red-400 focus:border-red-500 focus:ring-red-500' : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600'}`}
                    />
                    {buyerError('phone')}
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label htmlFor="checkout-email" className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <Mail className="size-3.5 text-slate-400" />
                      Email nhận hợp đồng điện tử & kích hoạt tài khoản *
                    </label>
                    <input
                      {...buyerInput('email')}
                      type="email"
                      value={customerInfo.email}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, email: e.target.value })}
                      placeholder="VD: contact@digitalent.vn"
                      className={`w-full rounded-xl border px-3.5 py-2 text-xs font-semibold outline-none focus:ring-1 ${buyerFieldErrors.email ? 'border-red-400 focus:border-red-500 focus:ring-red-500' : 'border-slate-200 focus:border-emerald-600 focus:ring-emerald-600'}`}
                    />
                    {buyerError('email')}
                  </div>
                </div>

                <div className="pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 font-semibold select-none">
                    <input
                      type="checkbox"
                      checked={customerInfo.needInvoice}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, needInvoice: e.target.checked })}
                      className="size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Yêu cầu xuất Hóa đơn điện tử VAT (Hóa đơn GTGT) cho doanh nghiệp</span>
                  </label>
                </div>
              </div>

              {/* Thẻ 2: Hợp đồng đào tạo & Ký online */}
              <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-7 place-items-center rounded-lg bg-emerald-100 text-emerald-700 font-bold text-xs">
                      2
                    </span>
                    <h2 className="text-base font-bold text-slate-900">Ký chữ ký điện tử trực tuyến (e-Sign)</h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAgreementModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                  >
                    <FileText className="size-3.5" />
                    <span>Xem điều khoản hợp đồng</span>
                  </button>
                </div>

                {/* Chế độ ký: Vẽ tay hoặc Nhập tên */}
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setSignatureMode('draw')}
                      className={`px-3 py-1.5 rounded-lg transition-all ${
                        signatureMode === 'draw'
                          ? 'bg-white text-slate-900 font-bold shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ✍️ Ký tay trực tiếp
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSignatureMode('type');
                        setTypedSignature(customerInfo.representativeName);
                      }}
                      className={`px-3 py-1.5 rounded-lg transition-all ${
                        signatureMode === 'type'
                          ? 'bg-white text-slate-900 font-bold shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      🔤 Ký theo họ tên
                    </button>
                  </div>

                  {signatureMode === 'draw' && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">Màu mực:</span>
                      <button
                        type="button"
                        onClick={() => setInkColor('#0f3b82')}
                        className={`size-5 rounded-full border-2 transition-all ${
                          inkColor === '#0f3b82' ? 'border-amber-500 scale-110' : 'border-transparent'
                        }`}
                        style={{ background: '#0f3b82' }}
                        title="Mực xanh bút ký"
                      />
                      <button
                        type="button"
                        onClick={() => setInkColor('#1e293b')}
                        className={`size-5 rounded-full border-2 transition-all ${
                          inkColor === '#1e293b' ? 'border-amber-500 scale-110' : 'border-transparent'
                        }`}
                        style={{ background: '#1e293b' }}
                        title="Mực đen"
                      />
                    </div>
                  )}
                </div>

                {/* Vùng ký chữ ký số */}
                {signatureMode === 'draw' ? (
                  <div className="relative rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 hover:bg-white transition-all overflow-hidden">
                    <canvas
                      ref={canvasRef}
                      onMouseDown={startDrawing}
                      onMouseMove={draw}
                      onMouseUp={stopDrawing}
                      onMouseLeave={stopDrawing}
                      onTouchStart={startDrawing}
                      onTouchMove={draw}
                      onTouchEnd={stopDrawing}
                      className="w-full h-44 cursor-crosshair touch-none"
                    />

                    {/* Dòng hướng dẫn mờ */}
                    {!hasDrawn && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 select-none">
                        <PenTool className="size-6 mb-1 text-slate-300" />
                        <span className="text-xs font-semibold">Dùng chuột hoặc màn hình cảm ứng để ký tên tại đây</span>
                        <span className="text-[11px] text-slate-400">Đường ký mẫu tiêu chuẩn Việt Nam</span>
                      </div>
                    )}

                    {/* Đường nét đứt ký tên chuẩn hợp đồng */}
                    <div className="pointer-events-none absolute bottom-6 inset-x-8 border-b border-slate-300/60 flex justify-between text-[10px] text-slate-400">
                      <span>Dấu chữ ký số người đại diện</span>
                      <span>Ký trực tiếp</span>
                    </div>

                    {/* Nút xóa ký lại */}
                    {hasDrawn && (
                      <button
                        type="button"
                        onClick={clearSignature}
                        className="absolute top-2 right-2 rounded-lg bg-white/90 border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 shadow-xs flex items-center gap-1"
                      >
                        <RotateCcw className="size-3" />
                        <span>Xóa ký lại</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">Nhập họ tên đại diện để tạo chữ ký thư pháp điện tử:</label>
                      <input
                        type="text"
                        value={typedSignature}
                        onChange={(e) => setTypedSignature(e.target.value)}
                        placeholder={translateUi("Họ và tên...")}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold outline-none focus:border-emerald-600"
                      />
                    </div>

                    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-center">
                      <p className="text-[11px] text-slate-400 mb-1">Mẫu chữ ký điện tử hiển thị trên hợp đồng:</p>
                      <p
                        className="text-3xl font-serif italic text-blue-900 tracking-wider py-2 select-none"
                        style={{ fontFamily: 'Georgia, cursive' }}
                      >
                        {typedSignature || 'Chữ ký điện tử'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Trạng thái xác nhận chữ ký */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {!isSigned ? (
                    <button
                      type="button"
                      onClick={confirmSignature}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 shadow-xs flex items-center gap-1.5"
                    >
                      <Check className="size-3.5" />
                      <span>Xác nhận chữ ký này</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      <span>Đã đóng dấu chữ ký điện tử ({signatureDate})</span>
                    </div>
                  )}

                  <div className="text-[11px] text-slate-400 font-mono">
                    Mã xác thực: <b className="text-slate-600">{docHash}</b>
                  </div>
                </div>

                {/* Cam kết pháp lý */}
                <div className="pt-2 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-600 leading-relaxed select-none">
                    <input
                      type="checkbox"
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>
                      Tôi cam kết là đại diện hợp pháp của doanh nghiệp, đồng ý với các{' '}
                      <button
                        type="button"
                        onClick={() => setShowAgreementModal(true)}
                        className="text-emerald-700 font-bold underline"
                      >
                        Điều khoản Hợp đồng đào tạo trực tuyến
                      </button>{' '}
                      và cam kết thanh toán chi phí khóa học theo thông tin đã đăng ký.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* CỘT PHẢI: TÓM TẮT ĐƠN HÀNG & NÚT TIẾP TỤC */}
            <aside className="lg:sticky lg:top-6 space-y-4">
              <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                    <span>{translateUi("Khóa học đã chọn")}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.2 text-xs font-semibold text-slate-600">
                      {cartItems.length}
                    </span>
                  </h3>
                  <Link to="/enterprise/courses" className="text-xs font-semibold text-emerald-700 hover:underline">{translateUi("+ Thêm khóa")}</Link>
                </div>

                {cartItems.length === 0 && (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                    {translateUi('Các khóa đã chọn đều đã được mua hoặc miễn phí. Mỗi khóa chỉ mua một lần cho cả doanh nghiệp.')}
                  </p>
                )}

                {/* Danh sách khóa học trong đơn */}
                <div className="space-y-3 divide-y divide-slate-100">
                  {cartItems.map((item) => (
                    <div key={item.canonicalCode} className="pt-3 first:pt-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-black text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                              {item.canonicalCode}
                            </span>
                            <span className="text-[10px] font-bold text-slate-500">{translateUi("Bậc ")}{item.level} ({item.level === 3 ? translateUi('Nâng cao') : translateUi('Trung cấp')})
                            </span>
                          </div>
                          <h4 className="mt-1 text-xs font-bold text-slate-900 line-clamp-1">
                            {translateUi(item.course.title)}
                          </h4>
                          {boughtFor(item.canonicalCode) && (
                            <p className="mt-0.5 text-[10px] font-semibold text-amber-700">{translateUi(`Mua kèm ${boughtFor(item.canonicalCode)}`)}</p>
                          )}
                        </div>
                        {cartItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeCartItem(item.canonicalCode)}
                            className="text-slate-400 hover:text-rose-500 p-0.5"
                            title={translateUi("Xóa khóa này")}
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="text-slate-500">{translateUi("Cả doanh nghiệp học, không giới hạn số người")}</span>
                        <span className="font-bold text-slate-900">{item.price.toLocaleString('vi-VN')} ₫</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tóm lược chi phí */}
                <div className="rounded-2xl bg-slate-50 p-4 space-y-2 text-xs border border-slate-200/70">
                  <div className="flex justify-between text-slate-600">
                    <span>{translateUi("Tạm tính (")}{cartItems.length}{translateUi(" khóa):")}</span>
                    <span className="font-semibold text-slate-900">{totalAmount.toLocaleString('vi-VN')} ₫</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>{translateUi("Ưu đãi dùng thử doanh nghiệp:")}</span>
                    <span className="font-semibold text-emerald-600">{translateUi("Miễn phí mở rộng phạm vi Cấp 1")}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Thuế GTGT (VAT):</span>
                    <span className="font-semibold text-slate-900">0% (Đào tạo chuẩn)</span>
                  </div>
                  <div className="border-t border-slate-200 pt-2 flex justify-between text-sm font-bold text-slate-900">
                    <span>{translateUi("Tổng đầu tư đào tạo:")}</span>
                    <span className="text-emerald-700 text-base font-extrabold">{totalAmount.toLocaleString('vi-VN')} ₫</span>
                  </div>
                </div>

                {/* Nút hành động */}
                <button
                  type="button"
                  onClick={handleProceedToPayment}
                  disabled={isProcessing || cartItems.length === 0}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl py-3 px-4 text-xs font-bold text-white shadow-md hover:brightness-105 transition-all disabled:opacity-50"
                  style={{ background: 'var(--po-accent)' }}
                >
                  {isProcessing ? (
                    <span className="animate-spin inline-block size-4 border-2 border-white border-t-transparent rounded-full" />
                  ) : (
                    <CreditCard className="size-4" />
                  )}
                  <span>
                    {isProcessing ? 'Đang tạo hợp đồng...' : 'Ký duyệt & Mở thanh toán VietQR →'}
                  </span>
                </button>

                <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldCheck className="size-3.5 text-emerald-600" />
                  <span>Bảo mật giao dịch mã hóa 256-bit SSL</span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* ── MODAL: XEM ĐIỀU KHOẢN HỢP ĐỒNG ĐÀO TẠO TIÊU CHUẨN ── */}
      {showAgreementModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-200 max-h-[85vh] flex flex-col space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase text-emerald-700">Mẫu Hợp đồng điện tử</span>
                <h3 className="text-base font-bold text-slate-900">Hợp đồng Cung cấp Dịch vụ Đào tạo Chuẩn hóa Năng lực Số</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAgreementModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 text-xs text-slate-600 leading-relaxed pr-2">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-[11px]">
                <p><b>BÊN A (Đơn vị cung cấp):</b> CÔNG TY CỔ PHẦN CÔNG NGHỆ DIGITALENT AI</p>
                <p><b>BÊN B (Khách hàng):</b> {customerInfo.companyName || '[Tên Doanh nghiệp]'} - Đại diện: {customerInfo.representativeName || '[Người đại diện]'}</p>
              </div>

              <div>
                <h4 className="font-bold text-slate-800">Điều 1: Phạm vi và Mục tiêu đào tạo</h4>
                <p>
                  Bên A cấp quyền truy cập nền tảng đào tạo trực tuyến DigiTalent AI, các học phần bài giảng số hóa và hệ thống đánh giá theo Khung năng lực số quốc gia (Thông tư 02/2025/TT-BTTTT).
                </p>
              </div>

              <div>
                <h4 className="font-bold text-slate-800">Điều 2: Mở rộng phạm vi năng lực & quyền học</h4>
                <p>
                  Khi Bên B hoàn tất nghĩa vụ thanh toán, hệ thống sẽ tự động mở rộng phạm vi năng lực của Bên B tương ứng với các khóa học đã đăng ký. Mỗi khóa đã mua được mở cho toàn bộ nhân viên của Bên B, không giới hạn số người học; Bên B có toàn quyền phân công nhân viên và theo dõi tiến độ thời gian thực.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-slate-800">Điều 3: Tính pháp lý của Chữ ký điện tử</h4>
                <p>
                  Hợp đồng này được xác lập dưới dạng thông điệp dữ liệu điện tử có giá trị pháp lý tương đương bản gốc theo Luật Giao dịch điện tử số 20/2023/QH15 và Nghị định số 130/2018/NĐ-CP.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t flex justify-end">
              <button
                type="button"
                onClick={() => setShowAgreementModal(false)}
                className="rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm"
                style={{ background: 'var(--po-accent)' }}
              >{translateUi("Đã hiểu & Đóng")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default CourseCheckoutPage;
