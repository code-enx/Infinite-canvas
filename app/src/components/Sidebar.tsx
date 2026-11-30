import { useState } from 'react';
import { useStore } from '../store/useStore';
import { Icon } from './Icon';

export function Sidebar() {
  const project = useStore((s) => s.project);
  const boardId = useStore((s) => s.boardId);
  const switchBoard = useStore((s) => s.switchBoard);
  const addBoard = useStore((s) => s.addBoard);
  const renameBoard = useStore((s) => s.renameBoard);
  const deleteBoard = useStore((s) => s.deleteBoard);
  const duplicateBoard = useStore((s) => s.duplicateBoard);
  const renameProject = useStore((s) => s.renameProject);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const boards = project.boards.filter((b) => b.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <aside className="sidebar">
      <div className="sidebar-section">
        <label className="field-label" htmlFor="project-name">Project</label>
        <input id="project-name" className="text-input" value={project.name} onChange={(e) => renameProject(e.target.value)} />
      </div>
      <div className="sidebar-section grow">
        <div className="row between">
          <span className="field-label">Boards</span>
          <button className="small-btn" onClick={() => addBoard()} title="New board">+ New</button>
        </div>
        <input className="text-input" placeholder="Filter boards…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ul className="board-list">
          {boards.map((b) => (
            <li key={b.id} className={b.id === boardId ? 'active' : ''}>
              {editing === b.id ? (
                <input
                  className="text-input"
                  autoFocus
                  defaultValue={b.name}
                  onBlur={(e) => {
                    renameBoard(b.id, e.target.value.trim() || b.name);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                />
              ) : (
                <button className="board-btn" onClick={() => switchBoard(b.id)} onDoubleClick={() => setEditing(b.id)} title="Double-click to rename">
                  <span className="board-name">{b.name}</span>
                  <span className="board-count">{b.objects.length}</span>
                </button>
              )}
              <div className="board-actions">
                <button className="icon-btn" title="Rename" onClick={() => setEditing(b.id)}><Icon name="rename" size={14} /></button>
                <button className="icon-btn" title="Duplicate" onClick={() => duplicateBoard(b.id)}><Icon name="duplicate" size={14} /></button>
                <button
                  className="icon-btn"
                  title="Delete board"
                  disabled={project.boards.length <= 1}
                  onClick={() => {
                    if (window.confirm(`Delete board "${b.name}" and its ${b.objects.length} objects? This cannot be undone.`)) deleteBoard(b.id);
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="sidebar-section">
        <Settings />
      </div>
    </aside>
  );
}

function Settings() {
  const settings = useStore((s) => s.project.settings);
  const update = useStore((s) => s.updateSettings);
  return (
    <details>
      <summary className="field-label">Canvas settings</summary>
      <label className="row between">
        Grid
        <select value={settings.grid} onChange={(e) => update({ grid: e.target.value as typeof settings.grid })}>
          <option value="dots">Dots</option>
          <option value="lines">Lines</option>
          <option value="none">None</option>
        </select>
      </label>
      <label className="row between">
        Grid size
        <input type="number" min={8} max={256} step={8} value={settings.gridSize} onChange={(e) => update({ gridSize: Math.max(4, Number(e.target.value) || 32) })} style={{ width: 64 }} />
      </label>
      <label className="row between">
        Snap to grid
        <input type="checkbox" checked={settings.snapToGrid} onChange={(e) => update({ snapToGrid: e.target.checked })} />
      </label>
      <label className="row between">
        Canvas colour
        <span>
          <input type="color" value={settings.canvasColor ?? '#ffffff'} onChange={(e) => update({ canvasColor: e.target.value })} />
          <button className="small-btn" onClick={() => update({ canvasColor: null })} title="Follow theme">auto</button>
        </span>
      </label>
    </details>
  );
}
