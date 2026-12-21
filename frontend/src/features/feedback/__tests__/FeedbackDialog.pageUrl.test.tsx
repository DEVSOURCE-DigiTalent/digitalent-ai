import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feedbackService } from '@/services/feedback.service';
import { FeedbackDialog } from '../components/FeedbackDialog';

function renderBugDialog() {
  render(<QueryClientProvider client={new QueryClient()}><FeedbackDialog type="BUG" onClose={vi.fn()} /></QueryClientProvider>);
  const [title, description, where] = screen.getAllByRole('textbox');
  fireEvent.change(title, { target: { value: 'Không mở được bài' } });
  fireEvent.change(description, { target: { value: 'Bấm vào bài học không có gì xảy ra.' } });
  return { where, form: title.closest('form')! };
}

describe('FeedbackDialog: "Gặp lỗi ở đâu?"', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['javascript:alert(1)', ' JaVaScRiPt:x', 'data:text/html,x', 'vbscript:x'])('refuses %j and does not send', async (value) => {
    const create = vi.spyOn(feedbackService, 'create').mockResolvedValue({ success: true, message: '', errors: [], data: { id: 'f1' } });
    const { where, form } = renderBugDialog();

    fireEvent.change(where, { target: { value } });

    expect(screen.getByRole('alert')).toHaveTextContent('Địa chỉ trang không hợp lệ.');
    expect(where).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /Gửi/ })).toBeDisabled();
    fireEvent.submit(form);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    'Trang Lộ trình, khi bấm Bắt đầu khóa An toàn thông tin',
    'Lỗi: không mở được bài',
    '/enterprise/me/courses',
    'https://app.example.com/a',
  ])('sends %j as the page', async (value) => {
    const create = vi.spyOn(feedbackService, 'create').mockResolvedValue({ success: true, message: '', errors: [], data: { id: 'f1' } });
    const { where, form } = renderBugDialog();

    fireEvent.change(where, { target: { value } });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.submit(form);
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ pageUrl: value })));
  });
});
