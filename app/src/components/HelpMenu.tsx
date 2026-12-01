import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { Icon } from './Icon';

const WEBSITE_URL = 'https://code-enx.github.io/Infinite-canvas/';
const ISSUES_URL = 'https://github.com/code-enx/Infinite-canvas/issues';

/** In-app Help menu; external links go through the platform bridge so Electron opens the system browser. */
export function HelpMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const platform = useStore((s) => s.platform);
  const setTips = useStore((s) => s.setTips);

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

  const openLink = (url: string) => {
    setOpen(false);
    void platform.openExternal(url).catch((error: unknown) => {
      window.alert(`Could not open this link in your browser.\n\n${url}\n\n${String((error as Error)?.message ?? error)}`);
    });
  };

  return (
    <div className="dropdown help-dropdown" ref={ref}>
      <button className={`small-btn${open ? ' active' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title="Help and support">
        <Icon name="help" size={16} />
        <span className="label-text">Help</span>
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className="dropdown-menu help-menu" role="menu" aria-label="Help and support">
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => { setOpen(false); setTips(true); }}>
            <span className="help-item-label"><Icon name="help" size={15} />Tips &amp; shortcuts</span>
          </button>
          <div className="dropdown-sep" />
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => openLink(WEBSITE_URL)}>
            <span>Website</span><Icon name="external" size={14} />
          </button>
          <button type="button" role="menuitem" className="dropdown-item" onClick={() => openLink(ISSUES_URL)}>
            <span>Report an issue</span><Icon name="external" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
