import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatDate } from '../../shared/export.ts';
import type { Category, Note, Topic } from '../../shared/types.ts';
import { Missing, PageHead } from '../App.tsx';
import { ExportButton, NameForm, SessionForm } from '../dialogs.tsx';
import { GENERAL, NoteItem, QuickNote, Standing } from '../notes.tsx';
import { localToday, temporaryId, useStore } from '../store.tsx';
import { DeleteButton, DialogButton, Icon, StatusChip } from '../ui.tsx';

export function TopicPage() {
  const { data } = useStore();
  const id = Number(useParams().topicId);
  const topic = data.topics.find((t) => t.id === id);
  return topic ? <TopicView key={topic.id} topic={topic} /> : <Missing />;
}

function TopicView({ topic }: { topic: Topic }) {
  const { data, model, send } = useStore();
  const navigate = useNavigate();
  return (
    <>
      <PageHead back={{ to: '/', name: 'Topics' }} title={topic.name}>
        {data.isAdmin && (
          <DialogButton label="New debriefing" title="New debriefing" className="primary">
            {(close) => <SessionForm topic={topic} close={close} />}
          </DialogButton>
        )}
        <ExportButton topic={topic} />
      </PageHead>
      <div className="columns">
        <Standing topic={topic} />
        <div className="content">
          <Sessions topic={topic} />
          <TopicNotes topic={topic} />
        </div>
      </div>
      {data.isAdmin && (
        <footer className="page-foot">
          <DialogButton label="Rename topic" title="Rename topic" className="quiet">
            {(close) => (
              <NameForm
                submitLabel="Save"
                initial={topic.name}
                maxLength={100}
                close={close}
                onSave={(name) => send('PATCH', `/topics/${topic.id}`, { name })}
              />
            )}
          </DialogButton>
          <DeleteButton
            label="Delete topic"
            title="Delete this topic?"
            onDelete={async () => {
              await send('DELETE', `/topics/${topic.id}`);
              navigate('/');
            }}
          >
            “<bdi>{topic.name}</bdi>” will be gone for good, with its goals, {model.sessionsOf(topic.id).length}{' '}
            debriefings and {model.notesOf(topic.id).length} notes. Export the notes first if you may need them.
          </DeleteButton>
        </footer>
      )}
    </>
  );
}

function Sessions({ topic }: { topic: Topic }) {
  const { data, model } = useStore();
  const [showAll, setShowAll] = useState(false);
  const sessions = model.sessionsOf(topic.id).reverse();
  const shown = showAll ? sessions : sessions.slice(0, 5);
  return (
    <section className="card">
      <header className="section-head">
        <h2>Debriefings</h2>
      </header>
      {sessions.length ? (
        <ul className="sessions">
          {shown.map((session) => {
            const pending = data.suggestions.filter((s) => s.sessionId === session.id).length;
            return (
              <li key={session.id}>
                <Link to={`/topics/${topic.id}/sessions/${session.id}`}>
                  <strong>{session.title}</strong>
                  {pending > 0 && <span className="badge">{pending} suggested</span>}
                  <small>{formatDate(session.date)}</small>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">
          {data.isAdmin
            ? 'Start with a debriefing to write down what to improve.'
            : 'Nothing here yet. An admin creates the first one.'}
        </p>
      )}
      {sessions.length > shown.length && (
        <div className="actions">
          <button type="button" className="quiet" onClick={() => setShowAll(true)}>
            Show all {sessions.length}
          </button>
        </div>
      )}
    </section>
  );
}

function TopicNotes({ topic }: { topic: Topic }) {
  const { data, model, send } = useStore();
  const live = model.notesOf(topic.id).filter(model.isLive);
  const categories = model.categoriesOf(topic.id);
  const loose = live.filter((n) => n.categoryId === null);
  return (
    <section className="card">
      <header className="section-head">
        <h2>Live notes</h2>
        {live.length > 0 && <span className="count">{live.length}</span>}
      </header>
      {categories.map((category) => (
        <CategorySection
          key={category.id}
          topic={topic}
          category={category}
          notes={live.filter((n) => n.categoryId === category.id)}
        />
      ))}
      {(loose.length > 0 || categories.length === 0 || data.isAdmin) && (
        <CategorySection topic={topic} category={null} notes={loose} />
      )}
      {data.isAdmin && (
        <div className="actions">
          <DialogButton label="New category" title="New category">
            {(close) => (
              <NameForm
                submitLabel="Create category"
                maxLength={60}
                close={close}
                onSave={(name) => send('POST', `/topics/${topic.id}/categories`, { name })}
              />
            )}
          </DialogButton>
        </div>
      )}
    </section>
  );
}

function CategorySection(props: { topic: Topic; category: Category | null; notes: Note[] }) {
  const { topic, category, notes } = props;
  const { data, model, send } = useStore();
  const [adding, setAdding] = useState(false);
  const name = category?.name ?? GENERAL;
  return (
    <section className="group">
      <header className="group-head">
        <h3>{name}</h3>
        {data.isAdmin && (
          <div className="row-actions">
            <button
              type="button"
              className="icon"
              aria-label={`Add note to ${name}`}
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
            >
              <Icon name={adding ? 'close' : 'plus'} />
            </button>
            {category && (
              <DialogButton label={<Icon name="edit" />} ariaLabel={`Edit ${category.name}`} title="Category" className="icon">
                {(close) => (
                  <>
                    <NameForm
                      submitLabel="Save"
                      initial={category.name}
                      maxLength={60}
                      close={close}
                      onSave={(changed) => send('PATCH', `/categories/${category.id}`, { name: changed })}
                    />
                    <div className="actions">
                      <DeleteButton
                        label="Delete category"
                        title="Delete this category?"
                        onDelete={() => send('DELETE', `/categories/${category.id}`)}
                      >
                        Notes in “<bdi>{category.name}</bdi>” are kept and move to {GENERAL}.
                      </DeleteButton>
                    </div>
                  </>
                )}
              </DialogButton>
            )}
          </div>
        )}
      </header>
      {notes.length ? (
        <ul className="notes">
          {notes.map((note) => (
            <NoteItem key={note.id} note={note} side={<StatusChip status={model.statusOf(note)} />} />
          ))}
        </ul>
      ) : (
        !adding && <p className="empty">Nothing to improve here right now.</p>
      )}
      {adding && (
        <QuickNote
          placeholder="Write a note…"
          submitLabel="Add note"
          doneMessage="Added"
          autoFocus
          onCancel={() => setAdding(false)}
          onAdd={(title) => {
            const note = { title, categoryId: category?.id ?? null, sessionId: null };
            const shown = { ...note, resolve: '', id: temporaryId(), topicId: topic.id, date: localToday() };
            return send('POST', `/topics/${topic.id}/notes`, note, (d) => ({ ...d, notes: [...d.notes, shown] }));
          }}
        />
      )}
    </section>
  );
}
