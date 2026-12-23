import { useEffect, useRef } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  coursePaymentService, type CoursePayment, type CoursePaymentFilter, type CreateCoursePaymentRequest,
} from '@/services/course-payment.service';
import { useRefreshLearningData } from './use-assignments';
import { useRefreshSession } from './use-refresh-session';

export const COURSE_PAYMENTS_KEY = ['course-payments'] as const;

const HISTORY_KEY = [...COURSE_PAYMENTS_KEY, 'history'] as const;

export const PAYMENT_HISTORY_PAGE_SIZE = 10;

/** The organization's payments, newest first. */
export function useCoursePaymentHistory(status: CoursePaymentFilter | undefined, pageIndex: number) {
  return useQuery({
    queryKey: [...HISTORY_KEY, status ?? 'ALL', pageIndex],
    queryFn: () => coursePaymentService.history({ status, pageIndex, pageSize: PAYMENT_HISTORY_PAGE_SIZE }),
    placeholderData: keepPreviousData,
    // Opened again, it shows what happened meanwhile (a waiting payment may be paid or expired).
    staleTime: 0,
  });
}

/** How often the checkout page asks while the transfer has not arrived (the server asks payOS each time). */
export const PAYMENT_POLL_MS = 3000;

/** Once paid, the course list, ceilings and the session (/auth/me: a trial organization that buys becomes a customer) change. */
function useRefreshAfterPurchase() {
  const refresh = useRefreshLearningData();
  const refreshSession = useRefreshSession();
  return async () => {
    await refresh();
    await refreshSession().catch(() => undefined);
  };
}

/** Starts a payment for the cart: a payOS link + VietQR code (PENDING), or PAID at once on a server without a gateway. */
export function useCreateCoursePayment() {
  const queryClient = useQueryClient();
  const refreshAfterPurchase = useRefreshAfterPurchase();
  return useMutation({
    mutationFn: (request: CreateCoursePaymentRequest) => coursePaymentService.create(request),
    onSuccess: async (payment) => {
      queryClient.setQueryData([...COURSE_PAYMENTS_KEY, payment.id], payment);
      if (payment.status === 'PAID') await refreshAfterPurchase();
    },
  });
}

/** A payment, asked again every few seconds while it waits; refreshes the learning data once it turns PAID. */
export function useCoursePayment(id: string | null) {
  const refreshAfterPurchase = useRefreshAfterPurchase();
  const query = useQuery({
    queryKey: [...COURSE_PAYMENTS_KEY, id],
    queryFn: () => coursePaymentService.get(id!),
    enabled: Boolean(id),
    refetchInterval: (q) => ((q.state.data as CoursePayment | undefined)?.status === 'PENDING' ? PAYMENT_POLL_MS : false),
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });

  // Refresh once when this page sees the payment turn PAID (not on every render, not for one already paid when opened).
  const refreshRef = useRef(refreshAfterPurchase);
  refreshRef.current = refreshAfterPurchase;
  const seenStatus = useRef<string | undefined>(undefined);
  const status = query.data?.status;
  useEffect(() => {
    if (status === 'PAID' && seenStatus.current && seenStatus.current !== 'PAID') void refreshRef.current();
    seenStatus.current = status;
  }, [status]);
  return query;
}

export function useCancelCoursePayment() {
  const queryClient = useQueryClient();
  const refreshAfterPurchase = useRefreshAfterPurchase();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => coursePaymentService.cancel(id, reason),
    onSuccess: async (payment) => {
      queryClient.setQueryData([...COURSE_PAYMENTS_KEY, payment.id], payment);
      // payOS had already received the money: the payment is paid, not cancelled.
      if (payment.status === 'PAID') await refreshAfterPurchase();
    },
  });
}
