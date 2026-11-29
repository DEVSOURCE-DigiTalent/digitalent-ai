import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { InviteProgressBar } from '../components/InviteProgressBar';

afterEach(cleanup);

describe('invitation progress bar', () => {
  it('shows people sent, percent and time left while sending', () => {
    render(<InviteProgressBar progress={{ done: 3, total: 10, elapsedMs: 9000 }} closing="waiting" />);

    const bar = screen.getByRole('progressbar', { name: 'Tiến độ gửi lời mời' });
    // 3 of 10 invitations + the step that opens the survey = 3/11
    expect(bar).toHaveAttribute('aria-valuenow', '27');
    expect(bar).toHaveTextContent('Đang gửi lời mời · 3/10 người');
    expect(bar).toHaveTextContent('còn khoảng 21 giây');
    expect(bar).toHaveTextContent('27%');
  });

  it('says the survey is opening once every invitation is out, without reaching 100%', () => {
    render(<InviteProgressBar progress={{ done: 10, total: 10, elapsedMs: 30000 }} closing="running" />);

    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveTextContent('Đang mở khảo sát…');
    expect(bar).toHaveAttribute('aria-valuenow', '90');
    expect(bar).not.toHaveTextContent('còn khoảng');
  });

  it('counts only the invitations when nothing follows them', () => {
    render(<InviteProgressBar progress={{ done: 1, total: 4, elapsedMs: 1000 }} />);

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  });
});
