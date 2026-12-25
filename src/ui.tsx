import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { STATUS_LABEL } from '../shared/export.ts';
import type { HistoryEntry } from '../shared/model.ts';
import type { Status } from '../shared/types.ts';
import { useAction } from './store.tsx';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // The browser would focus the Close button; start in the first field instead.
    dialog.querySelector<HTMLElement>('form input:not([type=checkbox]), form textarea')?.focus();
  }, []);
  // Attached to the page body so it does not pick up styles from around its button.
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Dialogs can hold other dialogs, and React passes a child's close event up.
      onClose={(e) => e.target === e.currentTarget && onClose()}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={() => ref.current?.close()}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>,
    document.body,
  );
}

/** A button that opens a dialog. The content gets a function that closes it. */
export function DialogButton(props: {
  label: ReactNode;
  title: string;
  className?: string;
  ariaLabel?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className={props.className} aria-label={props.ariaLabel} onClick={() => setOpen(true)}>
        {props.label}
      </button>
      {open && (
        <Modal title={props.title} onClose={close}>
          {props.children(close)}
        </Modal>
      )}
    </>
  );
}

export function DeleteButton(props: {
  label?: string;
  title: string;
  children: ReactNode;
  onDelete: () => Promise<unknown>;
  ariaLabel?: string;
}) {
  const { busy, error, run } = useAction();
  return (
    <DialogButton label={props.label ?? 'Delete'} ariaLabel={props.ariaLabel} title={props.title} className="quiet danger-text">
      {(close) => (
        <>
          <p className="center">{props.children}</p>
          <ErrorText>{error}</ErrorText>
          <div className="actions">
            <button type="button" className="danger" disabled={busy} onClick={() => run(props.onDelete)}>
              Delete
            </button>
            <button type="button" onClick={close}>
              Keep it
            </button>
          </div>
        </>
      )}
    </DialogButton>
  );
}

export function ErrorText({ children }: { children: string }) {
  return children ? (
    <p className="error" role="alert">
      {children}
    </p>
  ) : null;
}

export function Field(props: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.children(id)}
      {props.hint && <small>{props.hint}</small>}
    </div>
  );
}

/** A form that saves, shows what went wrong, and blocks double submits. */
export function SaveForm(props: {
  submitLabel: string;
  onSave: () => Promise<unknown>;
  onCancel?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) void run(props.onSave);
  };
  return (
    <form onSubmit={submit} className={props.className}>
      {props.children}
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {props.submitLabel}
        </button>
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

const ICONS = {
  edit: 'M4 13.5V16h2.5L15 7.5 12.5 5zM11 6.5 13.5 9',
  plus: 'M10 4.5v11M4.5 10h11',
  close: 'm5.5 5.5 9 9m0-9-9 9',
  send: 'M10 15.5v-11M5.5 9 10 4.5 14.5 9',
};

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="line-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A text box that grows with its text. Enter submits and Shift+Enter starts a new line. */
export function GrowingText(props: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  label: string;
  placeholder?: string;
  maxLength: number;
  autoFocus?: boolean;
  /** What the Enter key says on a phone's keyboard. */
  enterKey?: 'send' | 'next';
  onBlur?: () => void;
  ref?: RefObject<HTMLTextAreaElement | null>;
}) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      props.onSubmit();
    } else if (event.key === 'Escape' && props.onCancel) {
      event.preventDefault();
      props.onCancel();
    }
  };
  return (
    <div className="growing" data-text={props.value}>
      <textarea
        ref={props.ref}
        dir="auto"
        rows={1}
        enterKeyHint={props.enterKey ?? 'send'}
        aria-label={props.label}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        // The person just pressed a button to write here.
        autoFocus={props.autoFocus}
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        onBlur={props.onBlur}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

/** Text that opens for editing on a double-click, a double tap, or Enter. Without `onEdit` it is just text. */
export function Editable({ onEdit, children }: { onEdit?: () => void; children: ReactNode }) {
  const lastClick = useRef(-Infinity);
  if (!onEdit) return <div className="note-main">{children}</div>;
  const click = (event: MouseEvent) => {
    if ((event.target as Element).closest('a')) return;
    // Not every phone counts two quick taps as a double-click, so the time between them counts too.
    if (event.detail > 1 || event.timeStamp - lastClick.current < 400) onEdit();
    lastClick.current = event.timeStamp;
  };
  return (
    <div
      className="note-main editable"
      title="Double-click to edit"
      tabIndex={0}
      onClick={click}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.target !== e.currentTarget) return;
        e.preventDefault();
        onEdit();
      }}
    >
      {children}
    </div>
  );
}

const GLYPH: Record<Status, string> = {
  improved: 'M4.5 8.4 7 10.8l4.5-5.4',
  partial: 'M4.5 8h7',
  not: 'M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6',
};

/** Colour plus a shape, so a mark reads without relying on colour alone. */
export function StatusGlyph({ status, label }: { status: Status; label?: string }) {
  return (
    <svg className={`glyph ${status}`} viewBox="0 0 16 16" role={label ? 'img' : undefined} aria-hidden={!label}>
      {label && <title>{label}</title>}
      <circle cx="8" cy="8" r="8" />
      <path d={GLYPH[status]} />
    </svg>
  );
}

export function StatusChip({ status }: { status: Status | null }) {
  return (
    <span className={`chip ${status ?? 'new'}`}>
      {status && <StatusGlyph status={status} />}
      {status ? STATUS_LABEL[status] : 'New'}
    </span>
  );
}

/** One mark per debriefing, oldest first. */
export function Trail({ history }: { history: HistoryEntry[] }) {
  if (!history.length) return null;
  return (
    <span className="trail">
      {history.map(({ session, status }) => (
        <StatusGlyph key={session.id} status={status} label={`${session.title}: ${STATUS_LABEL[status]}`} />
      ))}
    </span>
  );
}
