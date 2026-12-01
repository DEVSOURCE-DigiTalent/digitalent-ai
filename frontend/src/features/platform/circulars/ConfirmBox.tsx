import { useRef, type ReactNode } from 'react';
import { useDialogFocus } from '@/hooks/use-dialog-focus';

/** A short "are you sure" for the actions of PA-19 that companies feel (publish, archive, default). */
export function ConfirmBox({
  title,
  children,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(true, box, () => { if (!busy) onClose(); });
  return (
    <div className="pa-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div ref={box} className="pa-dialog pa-ci-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ci-confirm-title"
        onClick={(e) => e.stopPropagation()}>
        <h2 id="ci-confirm-title">{title}</h2>
        <div className="pa-ci-confirm-body">{children}</div>
        <footer>
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose} disabled={busy}>Thôi</button>
          <button type="button" className={`btn btn-small ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Đang xử lý…' : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
