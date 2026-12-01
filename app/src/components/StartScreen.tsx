import { useEffect } from 'react';
import { useStore, type RecentProject } from '../store/useStore';
import { useFileActions } from '../hooks/useFileActions';
import { Icon } from './Icon';

/** "3 min ago", "yesterday", "12 Mar" — short and good enough for a recent list. */
function when(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.round(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
}

/** Folder part of a path for the subtitle; browser locations are bare file names. */
function folderOf(location: string): string {
  const i = location.lastIndexOf('/');
  return i > 0 ? location.slice(0, i) : 'this browser';
}

/**
 * Start screen: shown when the app launches (and from the Home button). Create, open, continue
 * the autosaved session, or jump straight into one of the recent projects.
 */
export function StartScreen({ restored }: { restored: boolean }) {
  const recents = useStore((s) => s.recents);
  const project = useStore((s) => s.project);
  const location = useStore((s) => s.location);
  const dirty = useStore((s) => s.dirty);
  const setHome = useStore((s) => s.setHome);
  const forgetRecent = useStore((s) => s.forgetRecent);
  const isDesktop = useStore((s) => s.platform.kind === 'electron');
  const { newProject, open, openRecent } = useFileActions();

  // Something to go back to: a restored autosave, or the project the user was just working on.
  const objectCount = project.boards.reduce((n, b) => n + b.objects.length, 0);
  const canContinue = restored || dirty || location !== null || objectCount > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canContinue) setHome(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canContinue, setHome]);

  const openEntry = (r: RecentProject) => void openRecent(r);

  return (
    <div className="home" role="dialog" aria-label="Start">
      <div className="home-card">
        <aside className="home-side">
          <div className="home-brand">
            <svg width="40" height="40" viewBox="0 0 64 64" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="var(--accent)" />
              <path d="M18 32c0-5 3.5-8 7.5-8 6.5 0 8 16 13 16 4 0 7.5-3 7.5-8s-3.5-8-7.5-8c-5 0-6.5 16-13 16-4 0-7.5-3-7.5-8z" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
              <path d="M40 46l9-9 4 4-9 9-5 1z" fill="#fff" />
            </svg>
            <div>
              <strong>Infinite Canvas</strong>
              <span>Local-first whiteboard</span>
            </div>
          </div>
          {canContinue && (
            <button className="home-action primary" autoFocus onClick={() => setHome(false)}>
              <Icon name="check" size={18} />
              <span>
                Continue
                <small>{restored ? 'Restored autosave · ' : ''}{project.name}{dirty ? ' (unsaved)' : ''}</small>
              </span>
            </button>
          )}
          <button className={`home-action${canContinue ? '' : ' primary'}`} autoFocus={!canContinue} onClick={newProject}>
            <Icon name="plus" size={18} />
            <span>
              New project
              <small>Blank board, saved wherever you choose</small>
            </span>
          </button>
          <button className="home-action" onClick={() => void open()}>
            <Icon name="folder" size={18} />
            <span>
              Open file…
              <small>.icanvas.json</small>
            </span>
          </button>
          <div style={{ flex: 1 }} />
          <div className="home-foot" style={{ marginTop: 0 }}>
            {canContinue ? <span><kbd>Esc</kbd> back to the board</span> : <span>Drop a project file onto the window to open it</span>}
          </div>
        </aside>

        <section className="home-main">
          <h2>Recent projects</h2>
          {recents.length === 0 ? (
            <div className="recent-empty">
              Projects you open or save will show up here,
              <br />
              so next time you can jump straight back in.
            </div>
          ) : (
            <ul className="recent-list">
              {recents.map((r) => (
                <li key={r.location} tabIndex={0} onClick={() => openEntry(r)} onKeyDown={(e) => { if (e.key === 'Enter') openEntry(r); }} title={r.location}>
                  <span className="recent-icon"><Icon name="file" size={20} /></span>
                  <span className="recent-text">
                    <span className="recent-name">{r.name}</span>
                    <span className="recent-meta">{folderOf(r.location)} · {r.boards} {r.boards === 1 ? 'board' : 'boards'}</span>
                  </span>
                  <span className="recent-when">{when(r.openedAt)}</span>
                  <button
                    className="icon-btn recent-remove"
                    title="Remove from this list"
                    onClick={(e) => {
                      e.stopPropagation();
                      forgetRecent(r.location);
                    }}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="home-foot">
            <span>{isDesktop ? 'Files stay on this computer.' : 'The browser may ask permission before re-opening a file.'}</span>
            {recents.length > 0 && (
              <button className="small-btn" onClick={() => recents.forEach((r) => forgetRecent(r.location))}>
                Clear list
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
