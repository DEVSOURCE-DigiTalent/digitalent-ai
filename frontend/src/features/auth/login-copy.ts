export type LoginPortal = 'default' | 'enterprise' | 'individual';

/** The sign-in route authenticates existing accounts; public registration is enterprise only. */
export const LOGIN_PATH = '/login';

export interface LoginCopy {
  /** Small label above the title; none on the shared login page. */
  eyebrow?: string;
  subtitle: string;
  homePath: string;
  pricingPath?: string;
  /**
   * Where "create an account" leads: the open sign-up form ("/register"). "/business/register" and
   * "/individual/register" need a plan in the query and send visitors without one back to pricing.
   */
  registerPath: string;
  registerLabel: string;
  /** Line set over the picture: lead, emphasis (serif italic), tail. */
  quoteLead: string;
  quoteEmphasis: string;
  quoteTail: string;
  /** Puts the emphasis and tail on their own line (the lead is a sentence of its own). */
  quoteBreak?: boolean;
}

/** 'default' is the login page; 'enterprise' and 'individual' are the two sign-up pages, which share the frame. */
export const LOGIN_COPY: Record<LoginPortal, LoginCopy> = {
  default: {
    subtitle: 'Tiếp tục hành trình phát triển năng lực của đội ngũ.',
    homePath: '/business',
    registerPath: '/business/try',
    registerLabel: 'Đăng ký ngay',
    quoteLead: 'Chào mừng trở lại.',
    quoteBreak: true,
    quoteEmphasis: 'Hành trình số',
    quoteTail: ' của bạn vẫn đang chờ.',
  },
  enterprise: {
    eyebrow: 'Doanh nghiệp',
    subtitle: 'Quản lý năng lực số của đội ngũ bạn.',
    homePath: '/business',
    pricingPath: '/business/pricing',
    registerPath: '/business/try',
    registerLabel: 'Dùng thử miễn phí',
    quoteLead: 'Năng lực số của cả đội ngũ, ',
    quoteEmphasis: 'trên một màn hình.',
    quoteTail: '',
  },
  individual: {
    eyebrow: 'Cá nhân',
    subtitle: 'Tiếp tục lộ trình học của bạn.',
    homePath: '/individual',
    // Individual sign-up is retired (/individual/* redirects): these pages lead to the business trial
    pricingPath: '/business/pricing',
    registerPath: '/business/try',
    registerLabel: 'Dùng thử miễn phí',
    quoteLead: 'Một mục tiêu, ',
    quoteEmphasis: 'một lộ trình',
    quoteTail: ' dựng riêng cho bạn.',
  },
};
