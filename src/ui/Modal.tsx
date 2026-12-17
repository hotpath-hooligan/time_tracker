import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useKeyboardHeight } from './useKeyboardHeight';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Uses <dialog> for built-in focus trapping, Esc to close, and screen reader semantics. On a
 * phone it is a sheet at the bottom of the screen (CSS), lifted above the keyboard (`--kb`).
 */
export function Modal({ title, onClose, children }: Props) {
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
      className="modal"
      aria-label={title}
      style={{ '--kb': `${keyboard}px` } as CSSProperties}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
