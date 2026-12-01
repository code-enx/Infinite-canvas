import { useStore } from '../store/useStore';
import { viewportApi } from '../canvas/Canvas';
import { useFileActions } from '../hooks/useFileActions';
import { countWords } from '../model/document';
import { Icon } from './Icon';
import { FileMenu } from './FileMenu';
import { HelpMenu } from './HelpMenu';

export function TopBar() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const dirty = useStore((s) => s.dirty);
  const location = useStore((s) => s.location);
  const camera = useStore((s) => (s.project.boards.find((b) => b.id === s.boardId) ?? s.project.boards[0]).camera);
  const board = useStore((s) => s.project.boards.find((b) => b.id === s.boardId) ?? s.project.boards[0]);
  const selection = useStore((s) => s.selection);
  const canUndo = useStore((s) => (s.histories[s.boardId]?.past.length ?? 0) > 0);
  const canRedo = useStore((s) => (s.histories[s.boardId]?.future.length ?? 0) > 0);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const toggleDiag = useStore((s) => s.togglePenDiagnostics);
  const showDiag = useStore((s) => s.showPenDiagnostics);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const setHome = useStore((s) => s.setHome);
  const platform = useStore((s) => s.platform);
  const { save } = useFileActions();

  const words = board.objects.reduce((n, o) => n + (o.type === 'note' ? countWords(o.text) : o.type === 'checklist' ? o.items.reduce((m, i) => m + countWords(i.text), 0) : 0), 0);
  const tasks = board.objects.reduce((a, o) => (o.type === 'checklist' ? { done: a.done + o.items.filter((i) => i.done).length, total: a.total + o.items.length } : a), { done: 0, total: 0 });
  const status = `${location ? location.split('/').pop() : 'Unsaved project'} · ${board.name} · ${board.objects.length} objects · ${words} words${tasks.total ? ` · ${tasks.done}/${tasks.total} tasks` : ''}`;

  return (
    <header className="topbar">
      <button className="icon-btn" onClick={toggleSidebar} title="Toggle boards panel (Ctrl+B)"><Icon name="menu" /></button>
      <button className="icon-btn" onClick={() => setHome(true)} title="Start screen — recent projects"><Icon name="home" /></button>
      <div className="group">
        <FileMenu />
        <button className={`small-btn${dirty ? ' primary' : ''}`} onClick={() => void save()} title="Save (Ctrl+S)">
          <Icon name="save" size={15} />
          <span className="label-text">Save{dirty ? ' •' : ''}</span>
        </button>
      </div>
      <div className="group">
        <button className="small-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)"><Icon name="undo" size={16} /></button>
        <button className="small-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)"><Icon name="redo" size={16} /></button>
      </div>
      <div className="spacer" />
      <span className="status" title={`${status}\n${location ?? 'Not saved to a file yet — autosave keeps a recovery copy'}`}>
        {status}
        {selection.length ? ` · ${selection.length} selected` : ''}
      </span>
      <div className="spacer" />
      <div className="group">
        <button className="small-btn" onClick={() => viewportApi.zoomBy(1 / 1.2)} title="Zoom out (-)">−</button>
        <button className="small-btn mono" onClick={() => viewportApi.resetZoom()} title="Reset zoom to 100% (Ctrl+0)">{Math.round(camera.zoom * 100)}%</button>
        <button className="small-btn" onClick={() => viewportApi.zoomBy(1.2)} title="Zoom in (+)">+</button>
        <button className="small-btn" onClick={() => viewportApi.zoomToFit()} title="Zoom to fit everything (Shift+1)">Fit</button>
        <button className="small-btn" onClick={() => viewportApi.zoomToSelection()} disabled={!selection.length} title="Zoom to selection (Shift+2)">Sel</button>
      </div>
      <HelpMenu />
      <button className={`small-btn${showDiag ? ' active' : ''}`} onClick={toggleDiag} title="Show stylus pressure / pointer diagnostics"><Icon name="pen" size={15} /><span className="label-text">Pen diagnostics</span></button>
      <button className="small-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Toggle theme"><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} /></button>
      <span className="badge" title="Runtime shell">{platform.kind}</span>
      {platform.kind === 'electron' && (
        <button className="small-btn close-app-btn" onClick={() => window.icDesktop?.closeWindow()} title="Close Infinite Canvas" aria-label="Close Infinite Canvas"><Icon name="close" size={17} /></button>
      )}
    </header>
  );
}
