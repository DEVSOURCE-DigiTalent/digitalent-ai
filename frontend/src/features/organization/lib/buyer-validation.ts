import { isEmail, isVnPhone, MAX_EMAIL_LENGTH, MAX_PHONE_LENGTH } from '@/lib/validators';

export type BuyerField = 'representativeName' | 'phone' | 'email';
export type BuyerErrors = Partial<Record<BuyerField, string>>;

/** Longest buyer name the API (`CreateCoursePaymentUseCaseValidator`) accepts. */
export const MAX_BUYER_NAME_LENGTH = 200;

/** Fields in the order they appear on the form, so the first error is the first one to fix. */
export const BUYER_FIELD_ORDER: readonly BuyerField[] = ['representativeName', 'phone', 'email'];

/** Same limits as the API; empty fields are named, a field with no error is left out. */
export function buyerErrors(info: { representativeName: string; phone: string; email: string }): BuyerErrors {
  const errors: BuyerErrors = {};
  const name = info.representativeName.trim();
  const phone = info.phone.trim();
  const email = info.email.trim();

  if (!name) errors.representativeName = 'Nhập họ và tên người đại diện.';
  else if (name.length > MAX_BUYER_NAME_LENGTH) errors.representativeName = `Họ và tên tối đa ${MAX_BUYER_NAME_LENGTH} ký tự.`;

  if (!phone) errors.phone = 'Nhập số điện thoại liên hệ.';
  else if (phone.length > MAX_PHONE_LENGTH || !isVnPhone(phone)) errors.phone = 'Số điện thoại không hợp lệ.';

  if (!email) errors.email = 'Nhập email nhận hợp đồng.';
  else if (email.length > MAX_EMAIL_LENGTH || !isEmail(email)) errors.email = 'Email không hợp lệ.';

  return errors;
}
