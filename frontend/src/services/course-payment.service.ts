import apiClient from './api-client';
import type { ApiResponse } from '../types/api';

/** PENDING (waiting for the transfer) / PAID (courses open) / CANCELLED / EXPIRED / FAILED (payOS made no link). */
export type CoursePaymentStatus = 'PENDING' | 'PAID' | 'CANCELLED' | 'EXPIRED' | 'FAILED';

export interface CoursePaymentLine {
  code: string;
  title: string;
  amount: number;
  /** The Advanced course this Intermediate course was added for. */
  boughtWith?: string | null;
}

/** A payment of the organization for a cart of paid courses (payOS). The courses open only once it is PAID. */
export interface CoursePayment {
  id: string;
  orderCode: number;
  /** PAYOS, or NONE when the server has no gateway (demo: the courses opened at once). */
  provider: 'PAYOS' | 'NONE';
  status: CoursePaymentStatus;
  amount: number;
  currency: string;
  /** Transfer description inside the VietQR code. */
  description: string;
  lines: CoursePaymentLine[];
  checkoutUrl?: string | null;
  /** VietQR payload (EMVCo text) to draw as a QR code; only while PENDING. */
  qrCode?: string | null;
  accountBin?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  buyerName?: string | null;
  expiresAt: string;
  paidAt?: string | null;
  paidAmount?: number | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  failureCode?: string | null;
  createdAt: string;
  /** Paid: the new courses wait for the company's review before employees learn them (ISO). */
  reviewPendingSince?: string | null;
}

/** One payment in the history (no QR code: a waiting one is continued on the checkout page). */
export interface CoursePaymentHistoryItem {
  id: string;
  orderCode: number;
  provider: 'PAYOS' | 'NONE';
  status: CoursePaymentStatus;
  amount: number;
  paidAmount?: number | null;
  description: string;
  lines: CoursePaymentLine[];
  buyerName?: string | null;
  buyerEmail?: string | null;
  createdByName?: string | null;
  createdAt: string;
  expiresAt: string;
  paidAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
}

/** PAID, PENDING, or UNPAID = cancelled, expired or failed. */
export type CoursePaymentFilter = 'PAID' | 'PENDING' | 'UNPAID';

/** A page of the history; the totals cover every payment of the organization, whatever the filter. */
export interface CoursePaymentHistory {
  items: CoursePaymentHistoryItem[];
  pageIndex: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  totalPaid: number;
  paidCount: number;
  pendingCount: number;
  unpaidCount: number;
  /** Every month with paid money, oldest first. */
  months: CoursePaymentMonth[];
  /** Courses the organization bought that no payment here covers (before payOS). */
  otherCourseCodes: string[];
}

/** What one month paid for (`month` = yyyy-MM, the month the payment was made in, Vietnam time). */
export interface CoursePaymentMonth {
  month: string;
  amount: number;
  count: number;
  courseCodes: string[];
}

export interface CreateCoursePaymentRequest {
  courseIds: string[];
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  note?: string;
}

export const coursePaymentService = {
  history: async (params: { status?: CoursePaymentFilter; pageIndex: number; pageSize: number }) =>
    (await apiClient.get<ApiResponse<CoursePaymentHistory>>('/course-payments', { params })).data.data!,
  create: async (request: CreateCoursePaymentRequest) =>
    (await apiClient.post<ApiResponse<CoursePayment>>('/course-payments', request)).data.data!,
  get: async (id: string) =>
    (await apiClient.get<ApiResponse<CoursePayment>>(`/course-payments/${id}`)).data.data!,
  cancel: async (id: string, reason?: string) =>
    (await apiClient.post<ApiResponse<CoursePayment>>(`/course-payments/${id}/cancel`, { reason })).data.data!,
};
