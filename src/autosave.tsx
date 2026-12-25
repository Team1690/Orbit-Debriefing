import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { RequestError } from './store.tsx';
import { GrowingText } from './ui.tsx';

/** A pause this long in the typing saves it. */
const PAUSE_MS = 600;
const RETRY_MS = 4_000;

type Save = (text: string) => Promise<unknown>;

interface Draft {
  text: string;
  save: Save;
  sending: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

interface Autosave {
  /** Text that is still on its way to the server, by key. */
  unsaved: ReadonlyMap<string, string>;
  status: string;
  write: (key: string, text: string, save: Save) => void;
  flush: (key: string) => Promise<void>;
}

const AutosaveContext = createContext<Autosave | null>(null);

/**
 * Keeps typed text until the server has it, trying again as long as it takes. It
 * lives above the screens, so moving between them never loses a word.
 */
export function AutosaveProvider({ children }: { children: ReactNode }) {
  const [drafts] = useState(() => new Map<string, Draft>());
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, string>>(new Map());
  const [problem, setProblem] = useState('');
  const [savedOnce, setSavedOnce] = useState(false);

  const { write, flush } = useMemo(() => {
    const show = () => setUnsaved(new Map([...drafts].map(([key, draft]) => [key, draft.text])));
    const saveIn = (ms: number, key: string, draft: Draft) => {
      clearTimeout(draft.timer);
      draft.timer = setTimeout(() => void flush(key), ms);
    };
    const flush = async (key: string) => {
      const draft = drafts.get(key);
      if (!draft || draft.sending) return;
      clearTimeout(draft.timer);
      const { text } = draft;
      draft.sending = true;
      try {
        await draft.save(text);
        setProblem('');
        setSavedOnce(true);
        if (draft.text === text) drafts.delete(key);
        else saveIn(PAUSE_MS, key, draft);
      } catch (e) {
        if (e instanceof RequestError && e.status === 404) {
          // What it was written on has been deleted, so there is nowhere left to save it.
          drafts.delete(key);
        } else {
          setProblem(e instanceof Error ? e.message : String(e));
          saveIn(RETRY_MS, key, draft);
        }
      } finally {
        draft.sending = false;
        show();
      }
    };
    const write = (key: string, text: string, save: Save) => {
      const draft = drafts.get(key) ?? { text, save, sending: false };
      draft.text = text;
      draft.save = save;
      drafts.set(key, draft);
      saveIn(PAUSE_MS, key, draft);
      show();
    };
    return { write, flush };
  }, [drafts]);

  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === 'hidden') for (const key of drafts.keys()) void flush(key);
    };
    // The browser asks before closing the page while something is unsaved.
    const leave = (event: BeforeUnloadEvent) => {
      if (drafts.size) event.preventDefault();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('beforeunload', leave);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('beforeunload', leave);
    };
  }, [drafts, flush]);

  const failing = problem !== '' && unsaved.size > 0;
  const status = failing ? 'Not saved yet' : unsaved.size ? 'Saving…' : savedOnce ? 'Saved' : '';
  const autosave = useMemo(() => ({ unsaved, status, write, flush }), [unsaved, status, write, flush]);
  return (
    <AutosaveContext value={autosave}>
      {failing && (
        <p className="offline" role="alert">
          Your last changes are not saved yet, still trying. {problem}
        </p>
      )}
      {children}
    </AutosaveContext>
  );
}

export function useAutosave(): Autosave {
  const autosave = useContext(AutosaveContext);
  if (!autosave) throw new Error('useAutosave needs an AutosaveProvider');
  return autosave;
}

/** Enter goes on to the next resolve on the page. */
function focusNext() {
  const boxes = [...document.querySelectorAll<HTMLTextAreaElement>('.resolve textarea')];
  const current = document.activeElement as HTMLTextAreaElement;
  const next = boxes[boxes.indexOf(current) + 1];
  if (next) next.focus();
  else current.blur();
}

/** What to do about a note or a missed goal. With `save` it is a box to write in, which saves by itself. */
export function Resolve({ id, of, text, save }: { id: string; of: string; text: string; save?: Save }) {
  const { unsaved, write, flush } = useAutosave();
  // The server trims spaces off the ends. While typing, the box keeps the text exactly as typed.
  const [typed, setTyped] = useState<string | null>(null);
  const latest = unsaved.get(id) ?? text;
  if (save) {
    return (
      <div className="resolve">
        <GrowingText
          label={`Resolve for ${of}`}
          placeholder="Write a resolve…"
          maxLength={1000}
          enterKey="next"
          value={typed ?? latest}
          onChange={(value) => {
            setTyped(value);
            write(id, value, save);
          }}
          onSubmit={focusNext}
          onBlur={() => {
            setTyped(null);
            void flush(id);
          }}
        />
      </div>
    );
  }
  if (!latest.trim()) return null;
  return (
    <div className="resolve">
      <span className="tag">Resolve</span>
      <p>{latest}</p>
    </div>
  );
}
