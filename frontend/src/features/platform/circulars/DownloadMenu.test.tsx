import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DownloadMenu } from './DownloadMenu';

describe('DownloadMenu', () => {
  it('offers Word, PDF and JSON', () => {
    const onPick = vi.fn();
    render(<DownloadMenu dirty={false} busy={null} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống/ }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      expect.stringContaining('Word (.docx)'), expect.stringContaining('PDF'), expect.stringContaining('JSON'),
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: /Word/ }));
    expect(onPick).toHaveBeenCalledWith('word');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('asks to save first: Word and PDF are the saved circular', () => {
    render(<DownloadMenu dirty busy={null} onPick={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống/ }));
    expect(screen.getByRole('menuitem', { name: /Word/ })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: /PDF/ })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: /JSON/ })).toBeEnabled();
    expect(screen.getByText('Lưu thay đổi trước: Word và PDF lấy bản đã lưu.')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
