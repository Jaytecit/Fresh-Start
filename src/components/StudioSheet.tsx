import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';

const CloseSheet = createContext<(() => void) | undefined>(undefined);
export const useCloseStudioSheet = () => useContext(CloseSheet);

export function StudioSheet({ title, open, onClose, children }: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="studio-sheet" aria-labelledby={titleId}
      onCancel={onClose} onClick={(event) => {
        if (event.target !== ref.current) return;
        const bounds = ref.current.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}>
      <header className="studio-sheet-heading">
        <h2 id={titleId}>{title}</h2><button type="button" onClick={onClose}>Close</button>
      </header>
      <div className="studio-sheet-content"><CloseSheet.Provider value={onClose}>{open && children}</CloseSheet.Provider></div>
    </dialog>
  );
}
