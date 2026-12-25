import { useEffect, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { AdminMenu } from './dialogs.tsx';
import { SessionPage } from './pages/SessionPage.tsx';
import { TopicPage } from './pages/TopicPage.tsx';
import { Topics } from './pages/Topics.tsx';

export function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    // Braces matter: scrollTo returns a promise in newer browsers, which React would take for a cleanup.
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <header className="top">
        <Link to="/" className="brand" aria-label="Orbit 1690 Debrief">
          <img src="/icon.svg" alt="" width="32" height="32" />
          <span>Orbit 1690 Debrief</span>
        </Link>
        <div className="admin">
          <AdminMenu />
        </div>
      </header>
      {/* The key replays the short fade when the page changes. */}
      <main key={pathname}>
        <Routes>
          <Route path="/" element={<Topics />} />
          {/* An earlier version had a page here, which people may have saved. */}
          <Route path="/live" element={<Navigate to="/" replace />} />
          <Route path="/topics/:topicId" element={<TopicPage />} />
          <Route path="/topics/:topicId/sessions/:sessionId" element={<SessionPage />} />
          <Route path="*" element={<Missing />} />
        </Routes>
      </main>
    </>
  );
}

/** The centred top of every page: where you are, what you can do here. */
export function PageHead(props: {
  title: string;
  back?: { to: string; name: string };
  about?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      {props.back && (
        <Link to={props.back.to} className="back">
          <bdi>{props.back.name}</bdi>
        </Link>
      )}
      <h1>{props.title}</h1>
      {props.about && <div className="about">{props.about}</div>}
      {props.children && <div className="actions">{props.children}</div>}
    </header>
  );
}

export function Missing() {
  return (
    <PageHead
      title="This page isn't here"
      back={{ to: '/', name: 'Topics' }}
      about={<span>It may have been deleted.</span>}
    />
  );
}
