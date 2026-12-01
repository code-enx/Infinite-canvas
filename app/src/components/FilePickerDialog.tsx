import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { FILE_EXTENSION } from '../model/document';
import { useStore } from '../store/useStore';
import type { DirectoryEntry, SpecialFolder } from '../platform';
import { Icon } from './Icon';
import type { FilePickerRequest } from './FilePickerContext';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif']);
const isProjectFile = (name: string) => name.toLowerCase().endsWith('.json');
const extensionOf = (name: string) => {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
};
const childPath = (directory: string, name: string) => directory.endsWith('/') ? `${directory}${name}` : `${directory}/${name}`;
const errorText = (e: unknown) => String((e as Error)?.message ?? e);

function formatBytes(value: number) {
  if (!value) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  request: FilePickerRequest;
  onResolve(paths: string[] | null): void;
}

export function FilePickerDialog({ request, onResolve }: Props) {
  const bridge = window.icDesktop;
  const platform = useStore((s) => s.platform);
  const [places, setPlaces] = useState<SpecialFolder[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [pathDraft, setPathDraft] = useState('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [filename, setFilename] = useState(() => {
    if (request.mode === 'save-image') return request.suggestedName?.trim() || 'image.png';
    if (request.mode !== 'save-project') return '';
    const name = request.suggestedName?.trim() || 'project';
    return name.toLowerCase().endsWith(FILE_EXTENSION) ? name : `${name}${FILE_EXTENSION}`;
  });
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [folderName, setFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [overwritePath, setOverwritePath] = useState<string | null>(null);
  const alive = useRef(true);
  const pathInput = useRef<HTMLInputElement>(null);

  const loadDirectory = useCallback(async (target: string, relativeTo = '') => {
    if (!bridge) return false;
    setLoading(true);
    setError('');
    setSelectedPaths([]);
    try {
      const result = await bridge.listDirectory(target, relativeTo);
      if (!alive.current) return false;
      setCurrentPath(result.path);
      setPathDraft(result.path);
      setParentPath(result.parentPath);
      setEntries(result.entries);
      await platform.setPref('filePickerDirectory', result.path);
      return true;
    } catch (e) {
      if (alive.current) setError(`Could not open this folder: ${errorText(e)}`);
      return false;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [bridge, platform]);

  useEffect(() => {
    alive.current = true;
    if (!bridge) {
      setError('The desktop file browser is unavailable in this environment.');
      setLoading(false);
      return () => { alive.current = false; };
    }
    void (async () => {
      try {
        const shortcuts = await bridge.getSpecialFolders();
        if (!alive.current) return;
        setPlaces(shortcuts);
        const remembered = await platform.getPref<string>('filePickerDirectory', '');
        const home = shortcuts.find((p) => p.label === 'Home')?.path ?? '/';
        const initial = remembered || home;
        if (!(await loadDirectory(initial)) && initial !== home) await loadDirectory(home, home);
      } catch (e) {
        if (alive.current) {
          setError(`Could not open the file browser: ${errorText(e)}`);
          setLoading(false);
        }
      }
    })();
    return () => { alive.current = false; };
  }, [bridge, loadDirectory, platform]);

  const visibleEntries = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return entries.filter((entry) => {
      if (!showHidden && entry.name.startsWith('.')) return false;
      if (needle && !entry.name.toLocaleLowerCase().includes(needle)) return false;
      if (entry.isDirectory) return true;
      if (request.mode === 'open-images' || request.mode === 'save-image') return IMAGE_EXTENSIONS.has(extensionOf(entry.name));
      return isProjectFile(entry.name);
    });
  }, [entries, request.mode, search, showHidden]);

  const navigate = (target: string) => { if (target.trim()) void loadDirectory(target.trim(), currentPath); };

  const selectEntry = (entry: DirectoryEntry, event: React.MouseEvent) => {
    if (entry.isDirectory) {
      setSelectedPaths([entry.path]);
      return;
    }
    if (request.mode === 'save-project' || request.mode === 'save-image') setFilename(entry.name);
    if (request.mode === 'open-images' && (event.ctrlKey || event.metaKey)) {
      setSelectedPaths((paths) => paths.includes(entry.path) ? paths.filter((p) => p !== entry.path) : [...paths, entry.path]);
    } else {
      setSelectedPaths([entry.path]);
    }
  };

  const activateEntry = (entry: DirectoryEntry) => {
    if (entry.isDirectory) {
      navigate(entry.path);
      return;
    }
    if (request.mode === 'save-project' || request.mode === 'save-image') setFilename(entry.name);
    else onResolve([entry.path]);
  };

  const openSelection = () => {
    const selected = entries.filter((entry) => selectedPaths.includes(entry.path));
    const directory = selected.find((entry) => entry.isDirectory);
    if (directory) {
      navigate(directory.path);
      return;
    }
    const files = selected.filter((entry) => !entry.isDirectory);
    if (files.length) onResolve(request.mode === 'open-images' ? files.map((f) => f.path) : [files[0].path]);
  };

  const saveSelection = (event?: FormEvent) => {
    event?.preventDefault();
    const rawName = filename.trim();
    if (!rawName) { setError('Enter a file name to save.'); return; }
    if (rawName === '.' || rawName === '..' || rawName.includes('/') || rawName.includes('\\')) {
      setError('Enter a file name, not a folder path.');
      return;
    }
    let finalName = rawName;
    if (request.mode === 'save-project') {
      if (!finalName.toLowerCase().endsWith('.json')) finalName += FILE_EXTENSION;
    } else {
      if (!extensionOf(finalName)) finalName += extensionOf(request.suggestedName ?? '') || '.png';
      if (!IMAGE_EXTENSIONS.has(extensionOf(finalName))) {
        setError('Choose a supported image extension such as .png, .jpg, or .webp.');
        return;
      }
    }
    const target = childPath(currentPath, finalName);
    const existing = entries.find((entry) => entry.path === target && !entry.isDirectory);
    if (existing && overwritePath !== target) {
      setOverwritePath(target);
      setError('A file with that name already exists. Replace it?');
      return;
    }
    onResolve([target]);
  };

  const createFolder = async (event: FormEvent) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
      setError('Enter a valid folder name.');
      return;
    }
    if (!bridge) return;
    try {
      await bridge.createDirectory(currentPath, name);
      setCreatingFolder(false);
      setFolderName('');
      await loadDirectory(currentPath, currentPath);
    } catch (e) {
      setError(`Could not create folder: ${errorText(e)}`);
    }
  };

  const onDialogKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (overwritePath) { setOverwritePath(null); setError(''); }
      else onResolve(null);
    }
  };

  const isSaveMode = request.mode === 'save-project' || request.mode === 'save-image';
  const isImageMode = request.mode === 'open-images' || request.mode === 'save-image';
  const title = request.mode === 'open-project' ? 'Open a project' : request.mode === 'save-project' ? 'Save project as' : request.mode === 'save-image' ? 'Export an image' : 'Add images';
  const subtitle = request.mode === 'open-project' ? 'Choose an Infinite Canvas project from this computer.' : request.mode === 'save-project' ? 'Choose where to save your project file.' : request.mode === 'save-image' ? 'Choose where to export the image.' : 'Choose one or more images to place on your canvas.';
  const actionLabel = request.mode === 'open-project' ? 'Open project' : request.mode === 'save-project' ? 'Save project' : request.mode === 'save-image' ? 'Save image' : `Add ${selectedPaths.length || ''} image${selectedPaths.length === 1 ? '' : 's'}`;
  const canConfirm = isSaveMode ? !!filename.trim() && !!currentPath : selectedPaths.length > 0;

  return (
    <div className="file-picker-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onResolve(null); }}>
      <section className="modal file-picker" role="dialog" aria-modal="true" aria-labelledby="file-picker-title" onKeyDown={onDialogKeyDown}>
        <header className="fp-header">
          <div className="fp-heading-group">
            <span className="fp-header-mark"><Icon name={isImageMode ? 'image' : 'folder'} size={21} /></span>
            <div className="fp-heading-copy">
              <div className="fp-title-line">
                <h2 id="file-picker-title">{title}</h2>
                <span className="fp-device-tag">THIS DEVICE</span>
              </div>
              <p>{subtitle}</p>
            </div>
          </div>
          <button className="icon-btn fp-close" onClick={() => onResolve(null)} title="Close" aria-label="Close file browser"><Icon name="close" size={17} /></button>
        </header>

        <div className="fp-toolbar">
          <button className="small-btn" disabled={!parentPath || loading} onClick={() => parentPath && navigate(parentPath)} title="Go up one folder"><Icon name="folder" size={15} /> Up</button>
          <form className="fp-location" onSubmit={(e) => { e.preventDefault(); navigate(pathDraft); }}>
            <input ref={pathInput} aria-label="Folder path" value={pathDraft} onChange={(e) => setPathDraft(e.target.value)} spellCheck={false} />
            <button className="small-btn" type="submit" disabled={loading}>Go</button>
          </form>
          <label className="fp-search"><span className="sr-only">Search files</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search this folder" /></label>
          <button className="small-btn" onClick={() => void loadDirectory(currentPath, currentPath)} disabled={!currentPath || loading} title="Refresh folder">↻</button>
        </div>

        <div className="fp-body">
          <aside className="fp-places" aria-label="Places">
            {places.map((place) => (
              <button key={`${place.label}:${place.path}`} className={place.path === currentPath ? 'active' : ''} onClick={() => navigate(place.path)}>
                <Icon name={place.label === 'Home' ? 'home' : place.label === 'Computer' ? 'folder' : 'file'} size={16} />
                {place.label}
              </button>
            ))}
            <div className="fp-sidebar-foot">Full filesystem access follows your account permissions.</div>
          </aside>

          <main className="fp-main">
            <div className="fp-list-head"><span>Name</span><span>Modified</span><span>Size</span></div>
            {creatingFolder && (
              <form className="fp-new-folder" onSubmit={(e) => void createFolder(e)}>
                <Icon name="folder" size={16} />
                <input autoFocus value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="New folder name" aria-label="New folder name" />
                <button className="small-btn" type="submit">Create</button>
                <button className="small-btn" type="button" onClick={() => { setCreatingFolder(false); setFolderName(''); }}>Cancel</button>
              </form>
            )}
            {error && <div className={`fp-message${overwritePath ? ' warning' : ''}`} role="status">{error}</div>}
            <div className="fp-list" role="listbox" aria-label="Files and folders" aria-multiselectable={request.mode === 'open-images'}>
              {loading ? <div className="fp-empty">Loading folder…</div> : visibleEntries.length === 0 ? <div className="fp-empty">No matching files or folders here.</div> : visibleEntries.map((entry) => {
                const selected = selectedPaths.includes(entry.path);
                return (
                  <button
                    key={entry.path}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`fp-entry${selected ? ' selected' : ''}`}
                    onClick={(e) => selectEntry(entry, e)}
                    onDoubleClick={() => activateEntry(entry)}
                    title={entry.path}
                  >
                    <span className="fp-entry-name"><Icon name={entry.isDirectory ? 'folder' : 'file'} size={16} />{entry.name}{entry.isDirectory ? '/' : ''}</span>
                    <span className="fp-entry-date">{entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleDateString() : '—'}</span>
                    <span className="fp-entry-size">{entry.isDirectory ? '—' : formatBytes(entry.size)}</span>
                  </button>
                );
              })}
            </div>
            <div className="fp-list-options">
              <label><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show hidden files</label>
              <button className="link-btn" onClick={() => { setCreatingFolder((v) => !v); setError(''); }}>New folder</button>
            </div>
          </main>
        </div>

        <footer className="fp-footer">
          {isSaveMode ? (
            <label className="fp-filename">File name<input value={filename} onChange={(e) => { setFilename(e.target.value); setOverwritePath(null); setError(''); }} onKeyDown={(e) => { if (e.key === 'Enter') saveSelection(); }} /></label>
          ) : (
            <span className="fp-selection-hint">{request.mode === 'open-images' ? 'Ctrl-click to select multiple images.' : 'Choose a .json project file.'}</span>
          )}
          <div className="fp-actions">
            <button className="small-btn" onClick={() => onResolve(null)}>Cancel</button>
            {overwritePath ? (
              <button className="small-btn primary" onClick={() => onResolve([overwritePath])}>Replace file</button>
            ) : (
              <button className="small-btn primary" disabled={!canConfirm || loading} onClick={isSaveMode ? () => saveSelection() : openSelection}>{actionLabel}</button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
