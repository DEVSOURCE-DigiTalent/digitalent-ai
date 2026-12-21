import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PaperSection } from '@/services/assessment-paper.service';
import { DeviceCheck } from '../components/DeviceCheck';
import { Stamp } from '../components/PaperTicket';
import { WorkRoad } from '../components/WorkRoad';
import { devicesFor, seenKey, stampOf, ticketAction, ticketRing } from '../lib/paper';

const NOW = new Date('2026-12-20T05:00:00Z');

describe('ticketRing', () => {
  it('counts whole days and how much of the time has gone', () => {
    const ring = ticketRing({ assignedAt: '2026-12-18T00:00:00Z', dueAt: '2026-12-24T00:00:00Z' }, NOW);
    expect(ring.days).toBe(4);
    expect(ring.elapsed).toBeCloseTo(0.375, 1);
    expect(ring.soon).toBe(false);
  });

  it('turns amber two days before and never goes below zero', () => {
    expect(ticketRing({ assignedAt: '2026-12-18T00:00:00Z', dueAt: '2026-12-22T00:00:00Z' }, NOW).soon).toBe(true);
    const late = ticketRing({ assignedAt: '2026-12-01T00:00:00Z', dueAt: '2026-12-10T00:00:00Z' }, NOW);
    expect(late).toMatchObject({ days: 0, elapsed: 1, soon: true });
  });
});

describe('paper words', () => {
  it('asks for the camera only when a block films', () => {
    expect(devicesFor(['ESSAY', 'FILE_UPLOAD'])).toEqual({ camera: false, micro: false });
    expect(devicesFor(['AUDIO_SCENARIO'])).toEqual({ camera: false, micro: true });
    expect(devicesFor(['ESSAY', 'VIDEO_PRESENTATION'])).toEqual({ camera: true, micro: true });
  });

  it('stamps what happened to a handed-in paper', () => {
    expect(stampOf('SUBMITTED')).toEqual({ text: 'Đã nộp', tone: 'info' });
    expect(stampOf('PASSED').text).toBe('Đạt');
    expect(stampOf('FAILED').tone).toBe('neutral');
    expect(stampOf('EXPIRED').text).toBe('Không nộp');
  });

  it('has one action per ticket', () => {
    expect(ticketAction({ status: 'ASSIGNED', overdue: false })).toBe('Làm bài');
    expect(ticketAction({ status: 'IN_PROGRESS', overdue: false })).toBe('Làm tiếp');
    expect(ticketAction({ status: 'IN_PROGRESS', overdue: true })).toBe('Xem');
    expect(ticketAction({ status: 'SUBMITTED', overdue: false })).toBe('Xem');
  });

  it('remembers a seen result per person and paper', () => {
    expect(seenKey('u1', 'a1')).not.toBe(seenKey('u2', 'a1'));
    expect(seenKey(undefined, 'a1')).toContain('anon');
  });
});

describe('Stamp', () => {
  it('only plays its landing when asked to', () => {
    const { rerender } = render(<Stamp tone="ok">Đạt</Stamp>);
    expect(screen.getByText('Đạt')).not.toHaveClass('is-drop');
    rerender(<Stamp tone="ok" drop>Đạt</Stamp>);
    expect(screen.getByText('Đạt')).toHaveClass('is-drop');
  });
});

describe('DeviceCheck', () => {
  it('says so when the browser cannot reach a camera', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    render(<DeviceCheck camera />);
    expect(screen.getByText('Kiểm tra camera và micro')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bật thử 5 giây' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Trình duyệt này không bật được camera hoặc micro');
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
  });

  it('points to the browser prompt when access is refused', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true });
    render(<DeviceCheck camera={false} />);
    expect(screen.getByText('Kiểm tra micro')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bật thử 5 giây' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cho phép');
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
  });
});

describe('WorkRoad', () => {
  const sections = [
    { id: 's1', title: 'Video thuyết trình' },
    { id: 's2', title: 'File slide' },
  ] as PaperSection[];

  it('marks done stops, the one in view and, after a try, what is missing', () => {
    const missing = new Map<string, string | null>([['s1', null], ['s2', 'Chưa có file']]);
    const onGo = vi.fn();
    const { rerender } = render(<WorkRoad sections={sections} missing={missing} tried={false} active="s2" onGo={onGo} />);
    expect(screen.getByRole('button', { name: /Phần 1: Video thuyết trình\. Đã xong/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Phần 2/ })).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByText('Chưa có file')).not.toBeInTheDocument();

    rerender(<WorkRoad sections={sections} missing={missing} tried active="s2" onGo={onGo} />);
    expect(screen.getByText('Chưa có file')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Phần 2/ }));
    expect(onGo).toHaveBeenCalledWith(sections[1]);
  });
});
