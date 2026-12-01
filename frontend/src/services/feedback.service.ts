import apiClient from './api-client';
import type { ApiResponse, PagedList } from '@/types/api';

export const FEEDBACK_CRITERIA = [
  { key: 'usabilityRating', label: 'Mức độ dễ sử dụng' },
  { key: 'learningContentRating', label: 'Chất lượng nội dung học' },
  { key: 'reportingRating', label: 'Theo dõi và báo cáo' },
] as const;

export type FeedbackCriterionKey = (typeof FEEDBACK_CRITERIA)[number]['key'];
type FeedbackCriteriaRatings = Partial<Record<FeedbackCriterionKey, number | null>>;

export interface FeedbackItem extends FeedbackCriteriaRatings {
  id: string;
  type: 'BUG' | 'FEEDBACK' | 'SUGGESTION';
  title: string;
  description: string;
  pageUrl?: string | null;
  rating?: number | null;
  screenshots?: string[] | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  adminNote?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  organizationName?: string | null;
}

export interface CreateFeedbackInput extends FeedbackCriteriaRatings {
  type: string;
  title: string;
  description: string;
  pageUrl?: string;
  rating?: number;
  screenshots?: string[];
}

export interface UpdateFeedbackInput {
  status: string;
  adminNote?: string;
}

export const feedbackService = {
  create: (data: CreateFeedbackInput) =>
    apiClient.post<ApiResponse<{ id: string }>>('/feedbacks', data).then((r) => r.data),

  /** type and status are filtered on the server, so the pages count only what the user sees. */
  getMine: (params?: { type?: 'FEEDBACK' | 'BUG' | 'SUGGESTION'; status?: string; pageIndex?: number; pageSize?: number }) =>
    apiClient
      .get<ApiResponse<PagedList<FeedbackItem>>>('/feedbacks/mine', { params })
      .then((r) => r.data),

  getAll: (params?: {
    pageIndex?: number;
    pageSize?: number;
    status?: string;
    type?: string;
    search?: string;
  }) =>
    apiClient
      .get<ApiResponse<PagedList<FeedbackItem>>>('/platform/feedbacks', { params })
      .then((r) => r.data),

  update: (id: string, data: UpdateFeedbackInput) =>
    apiClient.put<ApiResponse<{ success: boolean }>>(`/platform/feedbacks/${id}`, data).then((r) => r.data),
};
