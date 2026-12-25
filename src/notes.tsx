import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatDate, STATUS_LABEL } from '../shared/export.ts';
import {
  STATUSES,
  type Category,
  type Goal,
  type GoalMark,
  type Note,
  type PermanentNote,
  type Session,
  type Status,
  type Topic,
} from '../shared/types.ts';
import { Resolve } from './autosave.tsx';
import { NameForm } from './dialogs.tsx';
import { useAction, useStore } from './store.tsx';
import { DeleteButton, DialogButton, Editable, ErrorText, GrowingText, Icon, StatusGlyph, Trail } from './ui.tsx';

const NOTE_LENGTH = 500;
/** What notes without a category are listed under. */
export const GENERAL = 'General';

/** One tap per category, instead of a menu to open. Shows nothing in a topic without categories. */
export function CategoryPicker(props: {
  categories: Category[];
  value: number | null;
  onChange: (id: number | null) => void;
  children?: ReactNode;
}) {
  if (!props.categories.length && !props.children) return null;
  const options = props.categories.length ? [{ id: null, name: GENERAL }, ...props.categories] : [];
  return (
    <div className="picker" role="group" aria-label="Category">
      {options.map(({ id, name }) => (
        <button key={id} type="button" aria-pressed={id === props.value} onClick={() => props.onChange(id)}>
          <bdi>{name}</bdi>
        </button>
      ))}
      {props.children}
    </div>
  );
}

/**
 * The always-ready line for writing notes: type, press Enter, type the next one.
 * The text clears at once and comes back if saving fails.
 */
export function QuickNote(props: {
  placeholder: string;
  submitLabel: string;
  doneMessage: string;
  categories?: Category[];
  /** Set to let the writer add a category on the way. */
  onNewCategory?: (name: string) => Promise<{ id: number }>;
  onAdd: (title: string, categoryId: number | null) => Promise<unknown>;
  onCancel?: () => void;
  className?: string;
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<number | null>(null);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const categories = props.categories ?? [];
  // Someone else may have deleted the chosen category meanwhile.
  const categoryId = categories.some((c) => c.id === chosen) ? chosen : null;

  const add = () => {
    const title = text.trim();
    field.current?.focus();
    if (!title) return;
    setText('');
    setError('');
    props.onAdd(title, categoryId).then(
      () => setSaved((n) => n + 1),
      (e: Error) => {
        setError(e.message);
        setText((now) => (now ? `${title}\n${now}` : title));
      },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    add();
  };

  return (
    <form className={`quick-note ${props.className ?? ''}`} onSubmit={submit}>
      <CategoryPicker categories={categories} value={categoryId} onChange={setChosen}>
        {props.onNewCategory && (
          <DialogButton
            label={categories.length ? <Icon name="plus" /> : '+ Category'}
            ariaLabel="New category"
            title="New category"
            className="quiet"
          >
            {(close) => (
              <NameForm
                submitLabel="Create category"
                maxLength={60}
                close={close}
                onSave={async (name) => setChosen((await props.onNewCategory!(name)).id)}
              />
            )}
          </DialogButton>
        )}
      </CategoryPicker>
      <div className="write">
        <GrowingText
          ref={field}
          label={props.placeholder}
          placeholder={props.placeholder}
          maxLength={NOTE_LENGTH}
          value={text}
          onChange={setText}
          onSubmit={add}
          onCancel={props.onCancel}
          autoFocus={props.autoFocus}
        />
        <button type="submit" className="primary round" aria-label={props.submitLabel} disabled={!text.trim()}>
          <Icon name="send" />
        </button>
      </div>
      {props.children}
      <ErrorText>{error}</ErrorText>
      <p role="status" className="saved" key={saved}>
        {saved > 0 && !error && props.doneMessage}
      </p>
    </form>
  );
}

/** Changes a note where it stands. */
export function NoteEditor(props: {
  initial: { title: string; categoryId?: number | null };
  categories?: Category[];
  submitLabel?: string;
  onSave: (values: { title: string; categoryId: number | null }) => Promise<unknown>;
  close: () => void;
  /** The delete button. */
  children?: ReactNode;
}) {
  const [title, setTitle] = useState(props.initial.title);
  const [categoryId, setCategoryId] = useState(props.initial.categoryId ?? null);
  const { busy, error, run } = useAction();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // The writing bar may cover the buttons.
    form.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const save = () => {
    if (busy || !title.trim()) return;
    void run(async () => {
      await props.onSave({ title, categoryId });
      props.close();
    });
  };
  return (
    <form
      ref={form}
      className="note-editor"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <GrowingText
        label="Note"
        maxLength={NOTE_LENGTH}
        value={title}
        onChange={setTitle}
        onSubmit={save}
        onCancel={props.close}
        autoFocus
      />
      <CategoryPicker categories={props.categories ?? []} value={categoryId} onChange={setCategoryId} />
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || !title.trim()}>
          {props.submitLabel ?? 'Save'}
        </button>
        <button type="button" onClick={props.close}>
          Cancel
        </button>
        {props.children}
      </div>
    </form>
  );
}

/**
 * One line of text on a card, with what belongs to it around it. Admins
 * double-click it to change or delete it where it stands.
 */
function Item(props: {
  id: number;
  title: string;
  /** Where it is changed and deleted. */
  url: string;
  /** Given for notes, which can move to another category. */
  categories?: Category[];
  categoryId?: number | null;
  deleteTitle: string;
  deleteText: ReactNode;
  /** Small print under the text. */
  meta?: ReactNode;
  /** Beside the text. */
  side?: ReactNode;
  /** Under both, at full width. */
  children?: ReactNode;
}) {
  const { data, send } = useStore();
  const [editing, setEditing] = useState(false);
  // A new note shows up before the server has given it its real id.
  const saving = props.id < 0;
  if (editing) {
    return (
      <li className="note">
        <NoteEditor
          initial={props}
          categories={props.categories}
          close={() => setEditing(false)}
          onSave={(values) => send('PATCH', props.url, props.categories ? values : { title: values.title })}
        >
          <DeleteButton
            title={props.deleteTitle}
            ariaLabel={`Delete ${props.title}`}
            onDelete={() => send('DELETE', props.url)}
          >
            “<bdi>{props.title}</bdi>” {props.deleteText}
          </DeleteButton>
        </NoteEditor>
      </li>
    );
  }
  return (
    <li className={saving ? 'note saving' : 'note'}>
      <Editable onEdit={data.isAdmin && !saving ? () => setEditing(true) : undefined}>
        <p className="note-text">{props.title}</p>
        {props.meta && <p className="meta">{props.meta}</p>}
      </Editable>
      {props.side}
      {props.children}
    </li>
  );
}

/**
 * One note. Inside a debriefing it shows only the marks known at that point;
 * everywhere else, where the note stands today.
 */
export function NoteItem(props: {
  note: Note;
  session?: Session;
  /** Shows a box for writing what to do about the note. */
  resolving?: boolean;
  side?: ReactNode;
  children?: ReactNode;
}) {
  const { note, session } = props;
  const { model, send } = useStore();
  const origin = note.sessionId === null ? undefined : model.sessionById.get(note.sessionId);
  const writtenHere = session !== undefined && origin?.id === session.id;
  const history = session ? model.historyBefore(note, session) : model.historyOf(note);
  const url = `/notes/${note.id}`;
  return (
    <Item
      id={note.id}
      title={note.title}
      url={url}
      categories={model.categoriesOf(note.topicId)}
      categoryId={note.categoryId}
      deleteTitle="Delete this note?"
      deleteText="will be gone for good, with its resolve and its marks from every debriefing."
      side={props.side}
      meta={
        !writtenHere && (
          <>
            {origin ? (
              <Link to={`/topics/${origin.topicId}/sessions/${origin.id}`}>
                <bdi>{origin.title}</bdi>
              </Link>
            ) : (
              <span>{formatDate(note.date)}</span>
            )}
            {/* Elsewhere the latest mark already stands beside the note. */}
            {(session || history.length > 1) && <Trail history={history} />}
          </>
        )
      }
    >
      <Resolve
        id={url}
        of={note.title}
        text={note.resolve}
        save={props.resolving && note.id > 0 ? (resolve) => send('PATCH', url, { resolve }) : undefined}
      />
      {props.children}
    </Item>
  );
}

const GOAL_MARKS = { improved: 'Accomplished', not: 'Not accomplished' };

/** The small green, yellow and red buttons. Pressing the chosen one again clears it. */
function MarkButtons(props: {
  question: string;
  labels: Partial<Record<Status, string>>;
  current: Status | null;
  onMark: (status: Status | null) => Promise<unknown>;
}) {
  const [error, setError] = useState('');
  const mark = (pressed: Status) => {
    setError('');
    props.onMark(pressed === props.current ? null : pressed).catch((e: Error) => setError(e.message));
  };
  return (
    <div className="marking">
      <div className="review" role="group" aria-label={props.question}>
        {STATUSES.map((status) => {
          const label = props.labels[status];
          return (
            label && (
              <button
                key={status}
                type="button"
                className={status}
                aria-pressed={status === props.current}
                aria-label={label}
                title={label}
                onClick={() => mark(status)}
              >
                <StatusGlyph status={status} />
              </button>
            )
          );
        })}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

export function ReviewButtons({ note, session }: { note: Note; session: Session }) {
  const { model, send } = useStore();
  return (
    <MarkButtons
      question={`How much did “${note.title}” improve?`}
      labels={STATUS_LABEL}
      current={model.markIn(note, session)}
      onMark={(status) =>
        send('PUT', `/notes/${note.id}/review`, { sessionId: session.id, status }, (data) => {
          const others = data.reviews.filter((r) => r.noteId !== note.id || r.sessionId !== session.id);
          return { ...data, reviews: status ? [...others, { noteId: note.id, sessionId: session.id, status }] : others };
        })
      }
    />
  );
}

/** Notes under their category headings. */
export function NoteGroups(props: {
  topicId: number;
  notes: Note[];
  session: Session;
  resolving: boolean;
  side: (note: Note) => ReactNode;
  below?: (note: Note) => ReactNode;
}) {
  const { model } = useStore();
  return model.groupByCategory(props.topicId, props.notes).map(({ category, notes }) => (
    <section key={category?.id ?? 'none'} className="group">
      <h3>{category?.name ?? GENERAL}</h3>
      <ul className="notes">
        {notes.map((note) => (
          <NoteItem
            key={note.id}
            note={note}
            session={props.session}
            resolving={props.resolving}
            side={props.side(note)}
          >
            {props.below?.(note)}
          </NoteItem>
        ))}
      </ul>
    </section>
  ));
}

/** A card with a short list that admins add to in place. */
function ListCard(props: {
  className: string;
  title: string;
  addLabel: string;
  empty: string;
  form: (close: () => void) => ReactNode;
  children: ReactNode[];
}) {
  const { data } = useStore();
  const [adding, setAdding] = useState(false);
  return (
    <section className={props.className}>
      <header className="section-head">
        <h2>{props.title}</h2>
        {data.isAdmin && (
          <button
            type="button"
            className="icon"
            aria-label={adding ? 'Stop adding' : props.addLabel}
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            <Icon name={adding ? 'close' : 'plus'} />
          </button>
        )}
      </header>
      {adding && props.form(() => setAdding(false))}
      {props.children.length ? <ul className="notes">{props.children}</ul> : <p className="empty">{props.empty}</p>}
    </section>
  );
}

export function PermanentNotes({ notes, topicId }: { notes: PermanentNote[]; topicId: number | null }) {
  const { data } = useStore();
  if (!notes.length && !data.isAdmin) return null;
  return (
    <ListCard
      className="card permanent"
      title="Permanent notes"
      addLabel="Add permanent note"
      empty={topicId === null ? 'Shown in every debriefing of every topic.' : 'Shown in every debriefing of this topic.'}
      form={(close) => <PermanentAdd topicId={topicId} close={close} />}
    >
      {notes.map((note) => (
        <Item
          key={note.id}
          id={note.id}
          title={note.title}
          url={`/permanent-notes/${note.id}`}
          deleteTitle="Delete this permanent note?"
          deleteText={`will disappear from ${note.topicId === null ? 'every topic' : 'this topic'}, including past debriefings.`}
          meta={topicId !== null && note.topicId === null && 'In every topic'}
        />
      ))}
    </ListCard>
  );
}

function PermanentAdd({ topicId, close }: { topicId: number | null; close: () => void }) {
  const { send } = useStore();
  const [everywhere, setEverywhere] = useState(topicId === null);
  return (
    <QuickNote
      placeholder="Write a permanent note…"
      submitLabel="Add permanent note"
      doneMessage="Added"
      autoFocus
      onCancel={close}
      onAdd={(title) => send('POST', '/permanent-notes', { title, topicId: everywhere ? null : topicId })}
    >
      {topicId !== null && (
        <label className="check">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
          <span>Show in every topic</span>
        </label>
      )}
    </QuickNote>
  );
}

/** A goal in a debriefing, with how it went there. */
function GoalInDebriefing({ goal, session }: { goal: Goal; session: Session }) {
  const { data, model, send } = useStore();
  const mark = model.goalMarkIn(goal, session);
  const status = mark && (mark.accomplished ? 'improved' : 'not');
  const url = `/goals/${goal.id}/mark`;
  const setStatus = (pressed: Status | null) => {
    const accomplished = pressed && pressed === 'improved';
    return send('PUT', url, { sessionId: session.id, accomplished }, (d) => {
      const isThis = (m: GoalMark) => m.goalId === goal.id && m.sessionId === session.id;
      const before = d.goalMarks.find(isThis) ?? { goalId: goal.id, sessionId: session.id, resolve: '' };
      return { ...d, goalMarks: [...d.goalMarks.filter((m) => !isThis(m)), { ...before, accomplished }] };
    });
  };
  return (
    <GoalItem
      goal={goal}
      side={
        data.isAdmin ? (
          <MarkButtons
            question={`Was “${goal.title}” accomplished?`}
            labels={GOAL_MARKS}
            current={status}
            onMark={setStatus}
          />
        ) : (
          status && <StatusGlyph status={status} label={GOAL_MARKS[status]} />
        )
      }
    >
      {mark && status === 'not' && (
        <Resolve
          id={`${url}/${session.id}`}
          of={goal.title}
          text={mark.resolve}
          save={data.isAdmin ? (resolve) => send('PUT', url, { sessionId: session.id, resolve }) : undefined}
        />
      )}
    </GoalItem>
  );
}

/** A goal on the topic page. If the team missed it, that stands here until a later debriefing marks it accomplished. */
function GoalOnTopic({ goal }: { goal: Goal }) {
  const { model } = useStore();
  const missed = model.missedMark(goal);
  if (!missed) return <GoalItem goal={goal} />;
  const session = model.sessionById.get(missed.sessionId)!;
  return (
    <GoalItem
      goal={goal}
      side={<StatusGlyph status="not" label={GOAL_MARKS.not} />}
      meta={
        <Link to={`/topics/${session.topicId}/sessions/${session.id}`}>
          <bdi>{session.title}</bdi>
        </Link>
      }
    >
      <Resolve id={`/goals/${goal.id}/mark/${session.id}`} of={goal.title} text={missed.resolve} />
    </GoalItem>
  );
}

function GoalItem(props: { goal: Goal; side?: ReactNode; meta?: ReactNode; children?: ReactNode }) {
  const { goal, ...rest } = props;
  return (
    <Item
      id={goal.id}
      title={goal.title}
      url={`/goals/${goal.id}`}
      deleteTitle="Delete this goal?"
      deleteText="will be gone for good, with its marks and resolves from every debriefing."
      {...rest}
    />
  );
}

/** Goals and permanent notes: the same column on a topic and in each of its debriefings. */
export function Standing({ topic, session }: { topic: Topic; session?: Session }) {
  const { model, send } = useStore();
  return (
    <aside className="standing" aria-label="Goals and permanent notes">
      <ListCard
        className="goals"
        title="Goals"
        addLabel="Add goal"
        empty="No goals set yet."
        form={(close) => (
          <QuickNote
            placeholder="Write a goal…"
            submitLabel="Add goal"
            doneMessage="Added"
            autoFocus
            onCancel={close}
            onAdd={(title) => send('POST', `/topics/${topic.id}/goals`, { title })}
          />
        )}
      >
        {model.goalsOf(topic.id).map((goal) =>
          session ? (
            <GoalInDebriefing key={goal.id} goal={goal} session={session} />
          ) : (
            <GoalOnTopic key={goal.id} goal={goal} />
          ),
        )}
      </ListCard>
      <PermanentNotes notes={model.permanentFor(topic.id)} topicId={topic.id} />
    </aside>
  );
}
