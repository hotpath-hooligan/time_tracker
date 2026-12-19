import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useKeyboardHeight } from './useKeyboardHeight';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** The title still names the dialog for screen readers; the content heads it instead. */
  hideTitle?: boolean;
  className?: string;
  /** Opens with the title focused, or the dialog without one, not the first field, so a phone's keyboard doesn't cover the rest. */
  quiet?: boolean;
}

/**
 * Uses <dialog> for built-in focus trapping, Esc to close, and screen reader semantics. On a
 * phone it is a sheet at the bottom of the screen (CSS), lifted above the keyboard (`--kb`).
 */
export function Modal({ title, onClose, children, hideTitle = false, className, quiet = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const keyboard = useKeyboardHeight(true);

  useEffect(() => {
    const dialog = ref.current;
    // showModal focuses what has this attribute, which React doesn't write out.
    heading.current?.toggleAttribute('autofocus', quiet);
    dialog?.showModal();
    if (quiet && hideTitle) dialog?.focus();
    return () => dialog?.close();
  }, [quiet, hideTitle]);

  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      aria-label={title}
      tabIndex={quiet && hideTitle ? -1 : undefined}
      style={{ '--kb': `${keyboard}px` } as CSSProperties}
      onCancel={(e) => {
        e.preventDefault();
        // React passes the event on to a dialog this one is opened from: only the top one closes.
        e.stopPropagation();
        onClose();
      }}
    >
      {!hideTitle && (
        <h2 ref={heading} tabIndex={quiet ? -1 : undefined}>
          {title}
        </h2>
      )}
      {children}
    </dialog>
  );
}
