/**
 * Field rules shared by forms that send to the API. They follow the server (`CreateCoursePaymentUseCaseValidator`,
 * `InviteMembers`): same lengths and the same phone pattern. The e-mail rule is a little stricter than the API's
 * `EmailAddress` (which accepts `a@b`): the domain needs a dot, as in the individual and trial sign-ups.
 */

/** Longest e-mail the API and the database accept. */
export const MAX_EMAIL_LENGTH = 254;
/** Longest phone number the API and the database accept. */
export const MAX_PHONE_LENGTH = 30;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;
const PHONE_PATTERN = /^[0-9+()\s.-]{8,30}$/;

/** A bare address `name@domain.tld` without spaces, at most 254 characters. */
export function isEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

/** 8 to 30 characters of digits, `+`, spaces, brackets, dots and dashes (e.g. `0912345678`, `+84 912 345 678`). */
export function isVnPhone(value: string): boolean {
  return PHONE_PATTERN.test(value.trim());
}
