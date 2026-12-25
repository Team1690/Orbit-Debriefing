import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { exportTopic } from '../shared/export.ts';
import type { Session, Topic } from '../shared/types.ts';
import { localToday, useStore } from './store.tsx';
import { DialogButton, Field, SaveForm } from './ui.tsx';

export function ExportButton({ topic, className }: { topic: Topic; className?: string }) {
  return (
    <DialogButton label="Export notes" title="Export notes" className={className}>
      {() => <ExportPanel topic={topic} />}
    </DialogButton>
  );
}

function ExportPanel({ topic }: { topic: Topic }) {
  const { model } = useStore();
  const [message, setMessage] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const content = exportTopic(topic.id, model);

  const copy = async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(content);
      copied = true;
    } catch {
      // Browsers only offer the clipboard on https or localhost, not on a Wi-Fi address.
      area.current?.select();
      copied = document.execCommand('copy');
    }
    setMessage(copied ? 'Copied.' : 'Copying is blocked here. Select the text and copy it yourself.');
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${topic.name.replace(/[\\/:*?"<>|]+/g, ' ').trim()} notes ${localToday()}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <textarea ref={area} className="export" readOnly dir="auto" rows={14} value={content} aria-label="Exported notes" />
      <div className="actions">
        <button type="button" className="primary" onClick={copy}>
          Copy text
        </button>
        <button type="button" onClick={download}>
          Download file
        </button>
        <span role="status">{message}</span>
      </div>
    </>
  );
}

export function SessionForm(props: { topic: Topic; session?: Session; close: () => void }) {
  const { topic, session, close } = props;
  const { model, send } = useStore();
  const navigate = useNavigate();
  const [title, setTitle] = useState(() => session?.title ?? `Debriefing ${model.sessionsOf(topic.id).length + 1}`);
  const [date, setDate] = useState(session?.date ?? localToday());

  const save = async () => {
    if (session) {
      await send('PATCH', `/sessions/${session.id}`, { title, date });
      close();
    } else {
      const { id } = await send<{ id: number }>('POST', `/topics/${topic.id}/sessions`, { title, date });
      navigate(`/topics/${topic.id}/sessions/${id}`);
    }
  };

  return (
    <SaveForm submitLabel={session ? 'Save' : 'Create debriefing'} onSave={save} onCancel={close}>
      <Field label="Title">
        {(id) => (
          <input id={id} dir="auto" required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
        )}
      </Field>
      <Field label="Date">
        {(id) => <input id={id} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />}
      </Field>
    </SaveForm>
  );
}

/** A dialog body for anything that only has a name. */
export function NameForm(props: {
  submitLabel: string;
  initial?: string;
  maxLength: number;
  onSave: (name: string) => Promise<unknown>;
  close: () => void;
}) {
  const [name, setName] = useState(props.initial ?? '');
  return (
    <SaveForm
      submitLabel={props.submitLabel}
      onCancel={props.close}
      onSave={async () => {
        await props.onSave(name);
        props.close();
      }}
    >
      <Field label="Name">
        {(id) => (
          <input
            id={id}
            dir="auto"
            required
            maxLength={props.maxLength}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
    </SaveForm>
  );
}

function SignInForm({ close }: { close: () => void }) {
  const { send } = useStore();
  const [password, setPassword] = useState('');
  return (
    <SaveForm
      submitLabel="Sign in"
      onCancel={close}
      onSave={async () => {
        await send('POST', '/login', { password });
        close();
      }}
    >
      <Field label="Admin password">
        {(id) => (
          <input
            id={id}
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
    </SaveForm>
  );
}

export function AdminMenu() {
  const { data, send } = useStore();
  if (!data.isAdmin) {
    return (
      <DialogButton label="Admin sign in" title="Admin sign in" className="quiet">
        {(close) => <SignInForm close={close} />}
      </DialogButton>
    );
  }
  return (
    <button type="button" className="quiet" onClick={() => void send('POST', '/logout').catch(() => {})}>
      Sign out
    </button>
  );
}
