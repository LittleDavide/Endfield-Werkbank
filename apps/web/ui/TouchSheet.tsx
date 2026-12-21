import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useLocale } from './localization/LocaleProvider';

// A narrow desktop window and a laptop with an attached touchscreen keep the
// desktop controls. Both orientations of a phone use the same input model.
const phone = window.matchMedia(
  '(max-width: 900px) and (pointer: coarse) and (hover: none) and (not (any-pointer: fine))',
);
function subscribe(listener: () => void) {
  phone.addEventListener('change', listener);
  return () => phone.removeEventListener('change', listener);
}
export function useTouchWorkbench() {
  return useSyncExternalStore(subscribe, () => phone.matches);
}

export function TouchSheet({
  open,
  onDismiss,
  title,
  children,
}: {
  open: boolean;
  onDismiss: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { t } = useLocale();
  useEffect(() => {
    const panel = dialog.current!;
    if (open) {
      panel.showModal();
      panel.scrollTop = 0;
    } else panel.close();
  }, [open]);
  return (
    <dialog
      className="touch-sheet"
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <header className="panel-header">
        <h2>{title}</h2>
        <button
          type="button"
          className="panel-button"
          aria-label={t.close}
          onClick={onDismiss}
        >
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}
