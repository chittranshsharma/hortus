import React, { useEffect, useRef } from 'react';

interface NoteDialogProps {
  /** Personal message shown inside the folded letter */
  message: string;
  /** Callback to close the dialog */
  onClose: () => void;
}

export const NoteDialog: React.FC<NoteDialogProps> = ({ message, onClose }) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div
      className="letter-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="A note for you"
      onClick={onClose}
    >
      <div className="letter-card" onClick={(e) => e.stopPropagation()}>
        <button
          ref={closeBtnRef}
          className="letter-close"
          onClick={onClose}
          aria-label="Close the note"
        >
          ✕
        </button>
        <p className="letter-text">{message}</p>
      </div>
    </div>
  );
};

export default NoteDialog;
