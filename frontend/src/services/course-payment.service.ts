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

export interface CreateCoursePaymentRequest {
  courseIds: string[];
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  note?: string;
}

export const coursePaymentService = {
  create: async (request: CreateCoursePaymentRequest) =>
    (await apiClient.post<ApiResponse<CoursePayment>>('/course-payments', request)).data.data!,
  get: async (id: string) =>
    (await apiClient.get<ApiResponse<CoursePayment>>(`/course-payments/${id}`)).data.data!,
  cancel: async (id: string, reason?: string) =>
    (await apiClient.post<ApiResponse<CoursePayment>>(`/course-payments/${id}/cancel`, { reason })).data.data!,
};
