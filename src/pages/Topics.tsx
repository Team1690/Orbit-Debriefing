import { Link, useNavigate } from 'react-router';
import { formatDate, STATUS_LABEL } from '../../shared/export.ts';
import { STATUSES, type Topic } from '../../shared/types.ts';
import { PageHead } from '../App.tsx';
import { NameForm } from '../dialogs.tsx';
import { PermanentNotes } from '../notes.tsx';
import { useStore } from '../store.tsx';
import { DialogButton, StatusGlyph } from '../ui.tsx';

export function Topics() {
  const { data, send } = useStore();
  const navigate = useNavigate();
  return (
    <>
      <PageHead title="Topics">
        {data.isAdmin && (
          <DialogButton label="New topic" title="New topic" className="primary">
            {(close) => (
              <NameForm
                submitLabel="Create topic"
                maxLength={100}
                close={close}
                onSave={async (name) => {
                  const { id } = await send<{ id: number }>('POST', '/topics', { name });
                  navigate(`/topics/${id}`);
                }}
              />
            )}
          </DialogButton>
        )}
      </PageHead>
      {data.topics.length ? (
        <ul className="topics">
          {data.topics.map((topic) => (
            <TopicCard key={topic.id} topic={topic} />
          ))}
        </ul>
      ) : (
        <p className="empty big">
          {data.isAdmin
            ? 'Create a topic for something the team debriefs again and again, such as match strategy, pit crew or driver practice.'
            : 'No topics yet. An admin needs to sign in and create the first one.'}
        </p>
      )}
      <div className="narrow">
        <PermanentNotes notes={data.permanentNotes.filter((n) => n.topicId === null)} topicId={null} />
      </div>
    </>
  );
}

function TopicCard({ topic }: { topic: Topic }) {
  const { data, model } = useStore();
  const live = model.notesOf(topic.id).filter(model.isLive);
  const fresh = live.filter((n) => model.statusOf(n) === null).length;
  const sessions = model.sessionsOf(topic.id);
  const last = sessions.at(-1);
  const sessionIds = new Set(sessions.map((s) => s.id));
  const pending = data.suggestions.filter((s) => sessionIds.has(s.sessionId)).length;
  return (
    <li>
      <Link to={`/topics/${topic.id}`} className="card">
        <strong>{topic.name}</strong>
        <small>
          {last ? (
            <>
              <bdi>{last.title}</bdi>, {formatDate(last.date)}
            </>
          ) : (
            'No debriefings yet'
          )}
        </small>
        <span className="tally">
          {[...STATUSES].reverse().map((status) => {
            const count = live.filter((n) => model.statusOf(n) === status).length;
            return (
              count > 0 && (
                <span key={status}>
                  <StatusGlyph status={status} label={STATUS_LABEL[status]} /> {count}
                </span>
              )
            );
          })}
          {fresh > 0 && <span>{fresh} new</span>}
          {live.length === 0 && <span>No live notes</span>}
        </span>
        {pending > 0 && <span className="badge">{pending} suggested</span>}
      </Link>
    </li>
  );
}
