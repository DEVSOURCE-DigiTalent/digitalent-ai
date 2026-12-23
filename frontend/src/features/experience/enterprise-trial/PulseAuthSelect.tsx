import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

interface CustomSelectOption {
  value: string;
  label: string;
  dividerBefore?: boolean;
}

export type PulseAuthTone = 'light' | 'glass';

interface PulseAuthSelectProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  options: CustomSelectOption[];
  invalid?: boolean;
  /** The menu is drawn on <body>, out of reach of the form's own styles: a form on dark glass says so here. */
  tone?: PulseAuthTone;
  onChange: (value: string) => void;
}

interface MenuPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  openUpward: boolean;
  fontFamily: string;
}

export function PulseAuthSelect({
  id,
  label,
  placeholder,
  value,
  options,
  invalid = false,
  tone = 'light',
  onChange,
}: PulseAuthSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const viewportPadding = 12;
    const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPadding;
    const spaceAbove = rect.top - gap - viewportPadding;
    const estimatedHeight = Math.min(options.length * 40 + 16, 280);
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(280, openUpward ? spaceAbove : spaceBelow));

    setMenuPos({
      left: rect.left,
      width: rect.width,
      top: openUpward ? undefined : rect.bottom + gap,
      bottom: openUpward ? window.innerHeight - rect.top + gap : undefined,
      maxHeight,
      openUpward,
      fontFamily: getComputedStyle(trigger).fontFamily,
    });
  };

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      setActiveIndex(-1);
      return;
    }
    const idx = options.findIndex((opt) => opt.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    updateMenuPosition();
    requestAnimationFrame(() => menuRef.current?.focus());

    const handleReposition = () => updateMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
    // Cố ý chỉ chạy khi mở/đóng hoặc đổi số lựa chọn: thêm `value`, `options`, `updateMenuPosition` (đổi mỗi lần vẽ)
    // sẽ định vị lại và chuyển tiêu điểm vào menu sau mỗi lần chọn.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen((prev) => !prev);
    }
  };

  const handleListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (options.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && options[activeIndex]) {
      e.preventDefault();
      onChange(options[activeIndex].value);
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      // The menu is drawn on <body>: Tab goes on from the field it belongs to.
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div ref={rootRef} className="pulse-auth-select">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`pulse-auth-select-trigger${open ? ' pulse-auth-select-trigger--open' : ''}${
          !selectedOption ? ' pulse-auth-select-trigger--placeholder' : ''
        }`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-invalid={invalid ? true : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="pulse-auth-select-value">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={16}
          className={`pulse-auth-select-chevron${open ? ' pulse-auth-select-chevron--open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* On <body>: inside a transformed or scrolling section a fixed menu would be moved or cut off. */}
      {open && createPortal(
        <div
          ref={menuRef}
          id={`${id}-listbox`}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          className={`pulse-auth-select-menu${
            menuPos?.openUpward ? ' pulse-auth-select-menu--up' : ''
          }${tone === 'glass' ? ' pulse-auth-select-menu--glass' : ''}`}
          style={
            menuPos
              ? {
                  position: 'fixed',
                  left: `${menuPos.left}px`,
                  width: `${menuPos.width}px`,
                  top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
                  bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
                  fontFamily: menuPos.fontFamily,
                }
              : undefined
          }
          onKeyDown={handleListKeyDown}
        >
          <div
            className="pulse-auth-select-options"
            style={menuPos ? { maxHeight: `${menuPos.maxHeight}px` } : undefined}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              const isActive = index === activeIndex;
              return (
                <div key={option.value}>
                  {option.dividerBefore && (
                    <div className="pulse-auth-select-divider" role="separator" />
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`pulse-auth-select-option${
                      isSelected ? ' pulse-auth-select-option--selected' : ''
                    }${isActive ? ' pulse-auth-select-option--active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    <span className="pulse-auth-select-option-label">{option.label}</span>
                    {isSelected && (
                      <Check
                        size={15}
                        strokeWidth={2.5}
                        className="pulse-auth-select-check"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
