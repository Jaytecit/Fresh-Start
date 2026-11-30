import { useLayoutEffect, useRef, type ReactNode } from 'react';

const controls = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

export function ModalSurface({ className, labelledBy, onDismiss, children, focusKey }: {
  className: string;
  labelledBy: string;
  onDismiss?: () => void;
  children: ReactNode;
  focusKey?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.contains(document.activeElement) || document.activeElement === dialog) {
      (dialog.querySelector<HTMLElement>(controls) ?? dialog).focus();
    }
  }, [focusKey]);

  return (
    <dialog ref={ref} className={`sandbox-modal ${className}`} aria-modal="true" aria-labelledby={labelledBy}
      onCancel={event => { event.preventDefault(); onDismiss?.(); }}
      onClick={event => { if (event.target === event.currentTarget) onDismiss?.(); }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>(controls)].filter(el => el.getClientRects().length);
        const first = items[0], last = items.at(-1);
        if (!first || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >{children}</dialog>
  );
}
