import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { InviteProgressBar } from '../components/InviteProgressBar';
import { mailboxCount, mailboxOf, mailboxStates } from '@/lib/mail-route';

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

  it('names who the postman is delivering to and counts the letters that came back', () => {
    render(
      <InviteProgressBar
        progress={{
          done: 2,
          total: 5,
          elapsedMs: 4000,
          current: { fullName: 'Lê Thu Hà', department: 'Kế toán', position: 'Kế toán' },
          outcomes: ['sent', 'returned'],
        }}
        closing="waiting"
      />,
    );

    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveTextContent('1 thư bị trả lại');
    expect(bar).toHaveTextContent('Lê Thu Hà');
    // two answered mailboxes, the second one returned, three still waiting
    const boxes = bar.querySelectorAll('.tmr-box');
    expect([...boxes].map((box) => box.getAttribute('data-state')))
      .toEqual(['sent', 'returned', 'waiting', 'waiting', 'waiting']);
  });
});

describe("the postman's street", () => {
  it('gives everyone a mailbox while the street is long enough, else groups people', () => {
    expect(mailboxCount(12, 800)).toBe(12);
    expect(mailboxCount(30, 300)).toBe(6);
    expect(mailboxCount(3, 0)).toBe(3);
    expect(mailboxCount(0, 800)).toBe(0);
    expect(mailboxOf(29, 30, 6)).toBe(5);
    expect(mailboxOf(4, 30, 6)).toBe(0);
  });

  it('marks a group delivered only once everyone in it is answered, returned if any letter came back', () => {
    // 6 people in 3 mailboxes of 2
    expect(mailboxStates(3, 6, 3, ['sent', 'sent', 'sent'])).toEqual(['sent', 'waiting', 'waiting']);
    expect(mailboxStates(4, 6, 3, ['sent', 'sent', 'returned', 'sent'])).toEqual(['sent', 'returned', 'waiting']);
  });
});
