import { useEffect, useRef, useState } from 'react';
import { Canvas, viewportApi } from './canvas/Canvas';
import { Toolbar } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { PenDiagnostics } from './components/PenDiagnostics';
import { useKeyboard } from './hooks/useKeyboard';
import { useFileActions } from './hooks/useFileActions';
import { useStore, type PenSettings, type RecentProject, type Theme } from './store/useStore';
import { StartScreen } from './components/StartScreen';
import { TipsPanel } from './components/TipsPanel';
import { parseProject } from './model/document';

const AUTOSAVE_DEBOUNCE_MS = 800;

export default function App() {
  useKeyboard();
  const { save, saveAs, newProject, open } = useFileActions();
  const theme = useStore((s) => s.theme);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const showDiag = useStore((s) => s.showPenDiagnostics);
  const toast = useStore((s) => s.toast);
  const showHome = useStore((s) => s.showHome);
  const showTips = useStore((s) => s.showTips);
  const [ready, setReady] = useState(false);
  const [closePrompt, setClosePrompt] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [homeRestored, setHomeRestored] = useState(false);

  // ---- startup: preferences + crash recovery -------------------------------
  useEffect(() => {
    (async () => {
      const s = useStore.getState();
      const theme = await s.platform.getPref<Theme>('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      useStore.setState({ theme });
      const pen = await s.platform.getPref<Partial<PenSettings>>('pen', {});
      useStore.setState({ pen: { ...s.pen, ...pen } });
      const recents = await s.platform.getPref<RecentProject[]>('recentProjects', []);
      if (Array.isArray(recents)) s.setRecents(recents.filter((r) => r && typeof r.location === 'string'));
      const saved = await s.platform.readAutosave();
      let restored = false;
      if (saved) {
        try {
          // Re-validate through the parser so a corrupt autosave can never crash startup.
          const p = parseProject(JSON.stringify(saved));
          const location = await s.platform.getPref<string | null>('lastLocation', null);
          s.replaceProject(p, location);
          useStore.setState({ dirty: true });
          restored = p.boards.some((b) => b.objects.length > 0);
          setRecovered(restored);
        } catch {
          /* ignore corrupt autosave */
        }
      }
      // The start screen greets every launch; "Continue" is offered when an autosave came back.
      // Test hooks (screenshots / smoke) and `?nohome` skip it.
      const skipHome = /[?&]nohome\b/.test(location.search) || (window as unknown as { __icNoHome?: boolean }).__icNoHome === true;
      useStore.setState({ showHome: !skipHome });
      if (!skipHome) setRecovered(false); // the start screen's "Continue" already says so
      setHomeRestored(restored);
      setReady(true);
    })();
  }, []);

  // ---- autosave (debounced) ----------------------------------------------------
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.project === prev.project) return;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const st = useStore.getState();
        void st.platform.writeAutosave(st.project);
        void st.platform.setPref('lastLocation', st.location);
      }, AUTOSAVE_DEBOUNCE_MS);
    });
    const flush = () => {
      const st = useStore.getState();
      void st.platform.writeAutosave(st.project);
    };
    window.addEventListener('pagehide', flush);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      flush();
      // Browser: native "leave page?" prompt. Desktop: the shell shows its own Save/Don't save/Cancel
      // dialog — a beforeunload veto would silently make the window unclosable in Electron.
      if (useStore.getState().dirty && !useStore.getState().platform.handlesCloseGuard) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      unsub();
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [ready]);

  // ---- toast auto-hide ---------------------------------------------------------
  useEffect(() => {
    if (!toast) return;
    // Long notices stay long enough to be read.
    const id = setTimeout(() => useStore.getState().setToast(null), toast.length > 80 ? 9000 : 2500);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // ---- desktop shell integration: dirty flag + save-before-close ------------------------------
  useEffect(() => {
    if (!ready) return;
    const st = useStore.getState();
    st.platform.setDirty(st.dirty);
    const unsub = useStore.subscribe((s, prev) => {
      if (s.dirty !== prev.dirty) s.platform.setDirty(s.dirty);
    });
    const onRequestSave = () => {
      void save().then((ok) => useStore.getState().platform.saveDone(!!ok), () => useStore.getState().platform.saveDone(false));
    };
    window.addEventListener('ic:request-save', onRequestSave);
    const onConfirmClose = () => setClosePrompt(true);
    window.addEventListener('ic:confirm-close', onConfirmClose);
    return () => {
      unsub();
      window.removeEventListener('ic:request-save', onRequestSave);
      window.removeEventListener('ic:confirm-close', onConfirmClose);
    };
  }, [ready, save]);

  const decide = (d: 'save' | 'discard' | 'cancel') => {
    setClosePrompt(false);
    useStore.getState().platform.closeDecision(d);
  };
  useEffect(() => {
    if (!closePrompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); decide('cancel'); }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); decide('save'); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [closePrompt]);

  // Lite mode in a Firefox-family browser: no File System Access API → Save downloads copies.
  useEffect(() => {
    if (!ready) return;
    const st = useStore.getState();
    if (st.platform.kind === 'browser' && !('showSaveFilePicker' in window) && !window.matchMedia('(display-mode: standalone)').matches) {
      const t = window.setTimeout(() => useStore.getState().setToast('This browser cannot write files directly: Save will download a copy of your project (nothing is ever overwritten). Autosave still protects your work.'), 1200);
      return () => window.clearTimeout(t);
    }
  }, [ready]);

  // ---- native menu (desktop) ---------------------------------------------------
  useEffect(() => {
    const onMenu = (e: Event) => {
      const action = (e as CustomEvent<string>).detail;
      const s = useStore.getState();
      switch (action) {
        case 'new': newProject(); break;
        case 'open': void open(); break;
        case 'recent': s.setHome(true); break;
        case 'save': void save(); break;
        case 'saveAs': void saveAs(); break;
        case 'zoomIn': viewportApi.zoomBy(1.2); break;
        case 'zoomOut': viewportApi.zoomBy(1 / 1.2); break;
        case 'zoomReset': viewportApi.resetZoom(); break;
        case 'zoomFit': viewportApi.zoomToFit(); break;
        case 'sidebar': s.toggleSidebar(); break;
        case 'theme': s.setTheme(s.theme === 'dark' ? 'light' : 'dark'); break;
        case 'pen': s.togglePenDiagnostics(); break;
        case 'tips': s.setTips(!s.showTips); break;
      }
    };
    window.addEventListener('ic:menu', onMenu);
    return () => window.removeEventListener('ic:menu', onMenu);
  }, [newProject, open, save, saveAs]);

  if (!ready) return <div className="splash">Loading…</div>;

  return (
    <div className="app">
      <TopBar />
      <div className="main">
        {sidebarOpen && <Sidebar />}
        <div className="stage">
          <Canvas />
          <Toolbar />
          {showDiag && <PenDiagnostics />}
          {recovered && (
            <div className="banner">
              Restored your last autosaved session. <button className="small-btn" onClick={() => setRecovered(false)}>OK</button>
            </div>
          )}
          {showTips && <TipsPanel />}
          {showHome && <StartScreen restored={homeRestored} />}
          {toast && <div className="toast">{toast}</div>}
          {closePrompt && (
            <div className="modal-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) decide('cancel'); }}>
              <div className="modal" role="dialog" aria-modal="true" aria-labelledby="close-title">
                <h3 id="close-title">Save changes?</h3>
                <p>Unsaved work stays in autosave.</p>
                <div className="modal-actions">
                  <button className="small-btn" onClick={() => decide('cancel')}>Cancel</button>
                  <button className="small-btn" onClick={() => decide('discard')}>Don't save</button>
                  <button className="small-btn primary" autoFocus onClick={() => decide('save')}>Save</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
