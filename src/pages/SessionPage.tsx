import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { formatDate, STATUS_LABEL } from '../../shared/export.ts';
import type { Session, Suggestion, Topic } from '../../shared/types.ts';
import { Missing, PageHead } from '../App.tsx';
import { useAutosave } from '../autosave.tsx';
import { SessionForm } from '../dialogs.tsx';
import { NoteEditor, NoteGroups, QuickNote, ReviewButtons, Standing } from '../notes.tsx';
import { localToday, temporaryId, useAction, useStore } from '../store.tsx';
import { DeleteButton, DialogButton, Editable, ErrorText, Icon, StatusChip, StatusGlyph } from '../ui.tsx';

export function SessionPage() {
  const { data, model } = useStore();
  const params = useParams();
  const topic = data.topics.find((t) => t.id === Number(params.topicId));
  const session = model.sessionById.get(Number(params.sessionId));
  if (!topic || !session || session.topicId !== topic.id) return <Missing />;
  return <SessionView key={session.id} topic={topic} session={session} />;
}

function SessionView({ topic, session }: { topic: Topic; session: Session }) {
  const { data, send } = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const resolving = data.isAdmin && params.has('resolve');
  const written = data.notes.filter((n) => n.sessionId === session.id).length;
  return (
    <>
      <PageHead
        back={{ to: `/topics/${topic.id}`, name: topic.name }}
        title={session.title}
        about={
          <>
            <span>{formatDate(session.date)}</span>
            {data.isAdmin && (
              <>
                <DialogButton
                  label={<Icon name="edit" />}
                  ariaLabel="Edit debriefing"
                  title="Edit debriefing"
                  className="icon"
                >
                  {(close) => <SessionForm topic={topic} session={session} close={close} />}
                </DialogButton>
                <DeleteButton
                  title="Delete this debriefing?"
                  ariaLabel="Delete debriefing"
                  onDelete={async () => {
                    await send('DELETE', `/sessions/${session.id}`);
                    navigate(`/topics/${topic.id}`);
                  }}
                >
                  “<bdi>{session.title}</bdi>” will be gone for good, with the {written} notes written in it, its
                  suggestions, and the marks it gave to goals and earlier notes.
                </DeleteButton>
              </>
            )}
          </>
        }
      />
      {data.isAdmin && (
        <ModeSwitch resolving={resolving} onChange={(on) => setParams(on ? { resolve: '' } : {}, { replace: true })} />
      )}
      <div className="columns">
        <Standing topic={topic} session={session} />
        <div className="content">
          <EarlierNotes session={session} resolving={resolving} />
          <NewNotes topic={topic} session={session} resolving={resolving} />
        </div>
      </div>
      {!resolving && <Dock topic={topic} session={session} />}
    </>
  );
}

/** Stays at the top of the screen, so going back and forth is always one press in the same place. */
function ModeSwitch({ resolving, onChange }: { resolving: boolean; onChange: (resolving: boolean) => void }) {
  const { status } = useAutosave();
  return (
    <div className="modes">
      <div role="group" aria-label="Mode">
        <button type="button" aria-pressed={!resolving} onClick={() => onChange(false)}>
          Debrief
        </button>
        <button type="button" aria-pressed={resolving} onClick={() => onChange(true)}>
          Resolve mode
        </button>
      </div>
      <span role="status" className={status === 'Saved' ? 'saved-now' : ''}>
        {status}
      </span>
    </div>
  );
}

/** Writing stays within reach the whole debriefing. Admins add notes; everyone else suggests them. */
function Dock({ topic, session }: { topic: Topic; session: Session }) {
  const { data, model, send } = useStore();
  const categories = model.categoriesOf(topic.id);
  if (!data.isAdmin) {
    return (
      <QuickNote
        className="dock"
        placeholder="Suggest a note…"
        submitLabel="Send suggestion"
        doneMessage="Sent to the admins"
        categories={categories}
        onAdd={(title, categoryId) => send('POST', `/sessions/${session.id}/suggestions`, { title, categoryId })}
      />
    );
  }
  return (
    <QuickNote
      className="dock"
      placeholder="Write a note…"
      submitLabel="Add note"
      doneMessage="Added"
      categories={categories}
      onNewCategory={(name) => send('POST', `/topics/${topic.id}/categories`, { name })}
      onAdd={(title, categoryId) => {
        const note = { title, categoryId, sessionId: session.id };
        const shown = { ...note, resolve: '', id: temporaryId(), topicId: topic.id, date: localToday() };
        return send('POST', `/topics/${topic.id}/notes`, note, (d) => ({ ...d, notes: [...d.notes, shown] }));
      }}
    />
  );
}

function EarlierNotes({ session, resolving }: { session: Session; resolving: boolean }) {
  const { data, model } = useStore();
  const carried = model.carriedInto(session);
  const marked = carried.filter((n) => model.markIn(n, session)).length;
  return (
    <section className="card">
      <header className="section-head">
        <h2>Did we improve?</h2>
        {carried.length > 0 && (
          <span className="count">
            {marked} of {carried.length}
          </span>
        )}
      </header>
      {carried.length > 0 && (
        <progress value={marked} max={carried.length} aria-label="Notes marked" className={marked === carried.length ? 'full' : ''} />
      )}
      {carried.length ? (
        <NoteGroups
          topicId={session.topicId}
          notes={carried}
          session={session}
          resolving={resolving}
          side={(note) => {
            const mark = model.markIn(note, session);
            if (resolving) return mark && <StatusGlyph status={mark} label={STATUS_LABEL[mark]} />;
            if (data.isAdmin) return <ReviewButtons note={note} session={session} />;
            return mark ? <StatusChip status={mark} /> : <span className="chip new">Not marked yet</span>;
          }}
          below={(note) =>
            model.doneIn(note, session) && <p className="done">Improved twice in a row. It won't come back.</p>
          }
        />
      ) : (
        <p className="empty">Nothing to check from earlier debriefings.</p>
      )}
    </section>
  );
}

function NewNotes({ topic, session, resolving }: { topic: Topic; session: Session; resolving: boolean }) {
  const { data } = useStore();
  const notes = data.notes.filter((n) => n.sessionId === session.id);
  const suggestions = data.suggestions.filter((s) => s.sessionId === session.id);
  return (
    <section className="card">
      <header className="section-head">
        <h2>New notes</h2>
        {notes.length > 0 && <span className="count">{notes.length}</span>}
      </header>
      {suggestions.length > 0 && !resolving && (
        <section className="inbox">
          <h3>
            {suggestions.length} {suggestions.length === 1 ? 'suggestion' : 'suggestions'} to go through
          </h3>
          <ul className="notes">
            {suggestions.map((s) => (
              <SuggestionItem key={s.id} suggestion={s} topicId={topic.id} />
            ))}
          </ul>
        </section>
      )}
      {notes.length ? (
        // What became of these notes belongs to the next debriefings, so nothing is shown beside them here.
        <NoteGroups topicId={topic.id} notes={notes} session={session} resolving={resolving} side={() => null} />
      ) : (
        <p className="empty">
          {resolving
            ? 'No new notes to resolve.'
            : data.isAdmin
              ? 'Write the first one below. They come back in the next debriefing.'
              : 'No notes yet. Suggest one below.'}
        </p>
      )}
    </section>
  );
}

function SuggestionItem({ suggestion, topicId }: { suggestion: Suggestion; topicId: number }) {
  const { model, send } = useStore();
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const categories = model.categoriesOf(topicId);
  const category = categories.find((c) => c.id === suggestion.categoryId);
  const approve = (changes?: object) => send('POST', `/suggestions/${suggestion.id}/approve`, changes);
  if (editing) {
    return (
      <li className="note">
        <NoteEditor
          submitLabel="Approve"
          initial={suggestion}
          categories={categories}
          close={() => setEditing(false)}
          onSave={approve}
        />
      </li>
    );
  }
  return (
    <li className="note">
      <Editable onEdit={() => setEditing(true)}>
        <p className="note-text">{suggestion.title}</p>
        {category && (
          <p className="meta">
            <bdi>{category.name}</bdi>
          </p>
        )}
        <ErrorText>{error}</ErrorText>
      </Editable>
      <div className="row-actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          aria-label={`Approve ${suggestion.title}`}
          onClick={() => run(() => approve())}
        >
          Approve
        </button>
        <DeleteButton
          title="Delete this suggestion?"
          ariaLabel={`Delete ${suggestion.title}`}
          onDelete={() => send('DELETE', `/suggestions/${suggestion.id}`)}
        >
          “<bdi>{suggestion.title}</bdi>” will not become a note.
        </DeleteButton>
      </div>
    </li>
  );
}
