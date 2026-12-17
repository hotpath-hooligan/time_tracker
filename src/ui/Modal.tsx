import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useKeyboardHeight } from './useKeyboardHeight';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** The title still names the dialog for screen readers; the content heads it instead. */
  hideTitle?: boolean;
  className?: string;
}

/**
 * Uses <dialog> for built-in focus trapping, Esc to close, and screen reader semantics. On a
 * phone it is a sheet at the bottom of the screen (CSS), lifted above the keyboard (`--kb`).
 */
export function Modal({ title, onClose, children, hideTitle = false, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const keyboard = useKeyboardHeight(true);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      aria-label={title}
      style={{ '--kb': `${keyboard}px` } as CSSProperties}
      onCancel={(e) => {
        e.preventDefault();
        // React passes the event on to a dialog this one is opened from: only the top one closes.
        e.stopPropagation();
        onClose();
      }}
    >
      {!hideTitle && <h2>{title}</h2>}
      {children}
    </dialog>
  );
}
