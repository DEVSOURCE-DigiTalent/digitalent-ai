import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Download, FileCode2, FileText, Printer } from 'lucide-react';

export type DownloadKind = 'word' | 'pdf' | 'json';

const ITEMS: { kind: DownloadKind; label: string; hint: string; Icon: typeof FileText }[] = [
  { kind: 'word', label: 'Word (.docx)', hint: 'Đọc, chia sẻ, sửa trong Word', Icon: FileText },
  { kind: 'pdf', label: 'PDF', hint: 'Mở hộp thoại in, chọn "Lưu dưới dạng PDF"', Icon: Printer },
  { kind: 'json', label: 'JSON', hint: 'Để nhập lại hoặc sửa ngoài hệ thống', Icon: FileCode2 },
];

/**
 * "Tải xuống" of a circular in PA-19: Word and PDF are the saved circular (unsaved edits ask to save first), JSON is
 * what the editor holds now (it is read back by "Nhập file JSON" / "Thay bằng file").
 */
export function DownloadMenu({ dirty, busy, onPick }: { dirty: boolean; busy: DownloadKind | null; onPick: (kind: DownloadKind) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    // Focus the first item the person can use
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <div className="pa-ci-download" ref={root}>
      <button type="button" className="btn btn-ghost btn-small" aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
        onClick={() => setOpen((v) => !v)} disabled={busy !== null}>
        <Download size={14} aria-hidden="true" /> {busy ? 'Đang chuẩn bị…' : 'Tải xuống'} <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div id={menuId} className="pa-ci-download-menu" role="menu" aria-label="Tải thông tư" onKeyDown={moveFocus}>
          {ITEMS.map(({ kind, label, hint, Icon }) => {
            const blocked = dirty && kind !== 'json';
            return (
              <button key={kind} type="button" role="menuitem" disabled={blocked}
                onClick={() => { setOpen(false); onPick(kind); }}>
                <Icon size={16} aria-hidden="true" />
                <span><b>{label}</b><small>{hint}</small></span>
              </button>
            );
          })}
          {dirty && <p className="pa-ci-download-note">Lưu thay đổi trước: Word và PDF lấy bản đã lưu.</p>}
        </div>
      )}
    </div>
  );
}
