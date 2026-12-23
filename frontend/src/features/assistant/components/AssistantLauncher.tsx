import { useEffect, useRef, useState } from 'react';
import { Bot, ChevronLeft, ChevronRight } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';

interface AssistantLauncherProps {
  tucked: boolean;
  onTuckedChange: (tucked: boolean) => void;
  onOpen: () => void;
  /** The chat has just been closed: the keyboard goes on from here. */
  takeFocus: boolean;
}

/**
 * The assistant button and the tab on the screen edge that slides it in and out. Tucked, only the tab stays;
 * a mouse over it brings the button out for as long as it is there, a tap or Enter brings it out for good.
 */
export function AssistantLauncher({ tucked, onTuckedChange, onOpen, takeFocus }: AssistantLauncherProps) {
  useUiLanguage();
  const [peeking, setPeeking] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  const tabRef = useRef<HTMLButtonElement>(null);
  // Only as it appears: tucking the button later must not move the focus.
  const [focusFirst] = useState(takeFocus ? (tucked ? 'tab' : 'open') : null);
  useEffect(() => {
    if (focusFirst) (focusFirst === 'tab' ? tabRef : openRef).current?.focus({ preventScroll: true });
  }, [focusFirst]);
  const hidden = tucked && !peeking;
  const tabLabel = translateUi(tucked ? 'Hiện nút trợ lý AI' : 'Thu nút trợ lý AI vào mép');
  const TabIcon = hidden ? Bot : tucked ? ChevronLeft : ChevronRight;

  return (
    <div
      className="as-dock"
      data-tucked={tucked || undefined}
      data-peek={(tucked && peeking) || undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setPeeking(true);
      }}
      onPointerLeave={() => setPeeking(false)}
    >
      <button
        ref={openRef}
        type="button"
        className="as-fab"
        onClick={onOpen}
        aria-label={translateUi('Mở trợ lý hỗ trợ đào tạo')}
        title={translateUi('Trợ lý AI')}
        aria-hidden={hidden || undefined}
        tabIndex={hidden ? -1 : undefined}
      >
        <Bot size={22} aria-hidden="true" />
      </button>
      <button
        ref={tabRef}
        type="button"
        className="as-dock-tab"
        onClick={() => {
          setPeeking(false);
          onTuckedChange(!tucked);
        }}
        aria-label={tabLabel}
        title={tabLabel}
      >
        <TabIcon size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
