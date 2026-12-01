import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { useFileActions } from '../hooks/useFileActions';
import { Icon } from './Icon';

interface Item {
  label: string;
  shortcut?: string;
  onSelect?: () => void;
  separator?: boolean;
  disabled?: boolean;
}

/** "File" dropdown in the top bar: New / Open / Recent / Save / Save as. */
export function FileMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const dirty = useStore((s) => s.dirty);
  const location = useStore((s) => s.location);
  const setHome = useStore((s) => s.setHome);
  const platform = useStore((s) => s.platform);
  const quitShortcut = /Mac/i.test(navigator.platform) ? '⌘Q' : 'Ctrl+Q';
  const { newProject, open: openFile, save, saveAs } = useFileActions();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const items: Item[] = [
    { label: 'New project', shortcut: 'Ctrl+N', onSelect: newProject },
    { label: 'Open…', shortcut: 'Ctrl+O', onSelect: () => void openFile() },
    { label: 'Recent projects…', onSelect: () => setHome(true) },
    { separator: true, label: '' },
    { label: dirty ? 'Save •' : 'Save', shortcut: 'Ctrl+S', onSelect: () => void save() },
    { label: 'Save as…', shortcut: 'Ctrl+Shift+S', onSelect: () => void saveAs() },
  ];
  if (platform.kind === 'electron') {
    items.push({ separator: true, label: '' }, { label: 'Quit', shortcut: quitShortcut, onSelect: () => window.icDesktop?.closeWindow() });
  }

  return (
    <div className="dropdown file-dropdown" ref={ref}>
      <button className={`small-btn${open ? ' active' : ''}${dirty ? ' has-dot' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title={location ?? 'Not saved to a file yet'}>
        File
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="dropdown-menu" role="menu">
          {items.map((it, i) =>
            it.separator ? (
              <div key={i} className="dropdown-sep" />
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                className="dropdown-item"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect?.();
                }}
              >
                <span>{it.label}</span>
                {it.shortcut && <kbd>{it.shortcut}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
