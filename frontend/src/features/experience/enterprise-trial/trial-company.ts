/**
 * The company details of the enterprise trial sign-up (step 1): one set of choices and rules for the sign-up page and
 * for the panel on the landing page that starts it.
 */
export const OTHER_INDUSTRY = 'Khác';

export const TRIAL_INDUSTRIES: readonly string[] = [
  'Công nghệ thông tin',
  'Tài chính, Ngân hàng',
  'Sản xuất',
  'Thương mại, Bán lẻ',
  'Giáo dục',
  'Y tế',
  'Logistics, Vận tải',
  'Xây dựng, Bất động sản',
  'Dịch vụ',
  'Hành chính công',
  OTHER_INDUSTRY,
];

export const TRIAL_SIZES: readonly string[] = ['1-20', '21-100', '101-500', '500+'];

export interface TrialCompany {
  organizationName: string;
  ownerName: string;
  email: string;
  industry: string;
  /** Typed only when the industry is OTHER_INDUSTRY. */
  customIndustry: string;
  size: string;
}

export type TrialCompanyErrors = Partial<Record<keyof TrialCompany, string>>;

export const EMPTY_TRIAL_COMPANY: TrialCompany = {
  organizationName: '',
  ownerName: '',
  email: '',
  industry: '',
  customIndustry: '',
  size: '',
};

/** Order of the fields on screen: the first one with an error takes the focus. */
const FIELD_ORDER: readonly (keyof TrialCompany)[] = [
  'organizationName',
  'ownerName',
  'email',
  'industry',
  'size',
  'customIndustry',
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function trialCompanyErrors(company: TrialCompany): TrialCompanyErrors {
  const errors: TrialCompanyErrors = {};
  const email = company.email.trim();
  if (!company.organizationName.trim()) errors.organizationName = 'Nhập tên doanh nghiệp.';
  if (!company.ownerName.trim()) errors.ownerName = 'Nhập họ và tên người liên hệ.';
  if (!email) errors.email = 'Nhập email công việc.';
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Email công việc chưa đúng định dạng.';
  if (!company.industry) errors.industry = 'Chọn ngành hoạt động.';
  if (company.industry === OTHER_INDUSTRY && !company.customIndustry.trim()) {
    errors.customIndustry = 'Nhập tên ngành hoạt động của doanh nghiệp.';
  }
  if (!company.size) errors.size = 'Chọn quy mô nhân sự.';
  return errors;
}

export function firstTrialCompanyError(errors: TrialCompanyErrors): keyof TrialCompany | undefined {
  return FIELD_ORDER.find((field) => errors[field]);
}

/** Route state the landing panel hands to the sign-up page: never the address, which would show a name and an email. */
export function trialCompanyState(company: TrialCompany): { trialCompany: TrialCompany } {
  return { trialCompany: company };
}

/** The company details in a route state, or empty ones: a state may come from another page or an older version. */
export function readTrialCompany(state: unknown): TrialCompany {
  const stored = (state as { trialCompany?: unknown } | null)?.trialCompany;
  if (!stored || typeof stored !== 'object') return EMPTY_TRIAL_COMPANY;
  const text = (key: keyof TrialCompany) => {
    const value = (stored as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : '';
  };
  const industry = text('industry');
  const size = text('size');
  return {
    organizationName: text('organizationName'),
    ownerName: text('ownerName'),
    email: text('email'),
    industry: TRIAL_INDUSTRIES.includes(industry) ? industry : '',
    customIndustry: text('customIndustry'),
    size: TRIAL_SIZES.includes(size) ? size : '',
  };
}
