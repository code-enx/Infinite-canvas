import { useEffect } from 'react';
import { useStore, type Tool } from '../store/useStore';
import { isTypingTarget, viewportApi } from '../canvas/Canvas';
import { useFileActions } from './useFileActions';
import { imageFromBlob, pickImageFiles } from '../canvas/importers';
import { useFilePicker } from '../components/FilePickerContext';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', t: 'text', n: 'note', c: 'checklist', l: 'link', r: 'rect', o: 'ellipse', p: 'pen', e: 'eraser', k: 'connector' };

export function useKeyboard() {
  const { newProject, open, save, saveAs } = useFileActions();
  const { pickImages } = useFilePicker();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.file-picker')) return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const typing = isTypingTarget(e.target);

      // File shortcuts work everywhere; quit stays available after the Linux native menubar is hidden.
      if (s.platform.kind === 'electron' && mod && !e.shiftKey && e.key.toLowerCase() === 'q') { e.preventDefault(); window.icDesktop?.closeWindow(); return; }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); return; }
      if (mod && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); void saveAs(); return; }
      if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); void open(); return; }
      if (mod && e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); newProject(); return; }
      if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); s.toggleSidebar(); return; }

      if (typing) return; // let inputs / note editor handle the rest

      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); return; }
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); s.setSelection(s.board().objects.map((o) => o.id)); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); s.duplicateSelection(); return; }
      if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); s.copySelection(); return; }
      if (mod && e.key.toLowerCase() === 'x') { e.preventDefault(); s.copySelection(); s.deleteObjects(s.selection); return; }
      // Ctrl+V is handled by the window 'paste' event (Canvas) so images/URLs from other apps work too.
      if (mod && e.key.toLowerCase() === 'l') { e.preventDefault(); if (s.selection.length) s.toggleLock(s.selection); return; }
      if (mod && e.key === ']') { e.preventDefault(); s.bringForward(s.selection, e.shiftKey); return; }
      if (mod && e.key === '[') { e.preventDefault(); s.sendBackward(s.selection, e.shiftKey); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); viewportApi.zoomBy(1.2); return; }
      if (mod && e.key === '-') { e.preventDefault(); viewportApi.zoomBy(1 / 1.2); return; }
      if (mod && e.key === '0') { e.preventDefault(); viewportApi.resetZoom(); return; }
      if (mod) return;

      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); s.deleteObjects(s.selection); return; }
      if (e.key === 'Escape') { s.setSelection([]); s.setEditing(null); s.setTool('select'); return; }
      if (e.key === 'Enter' && s.selection.length === 1) {
        const o = s.board().objects.find((x) => x.id === s.selection[0]);
        if ((o?.type === 'note' || o?.type === 'link' || o?.type === 'checklist') && !o.locked) { e.preventDefault(); s.commit(); s.setEditing(o.id); }
        return;
      }
      if (e.key.toLowerCase() === 'i' && !e.altKey) {
        void (async () => {
          const files = s.platform.kind === 'electron' ? (await pickImages()) ?? [] : await pickImageFiles();
          if (!files.length) return;
          const c = viewportApi.centerWorld();
          const objs = [];
          let x = c.x - 200;
          for (const f of files) { const o = await imageFromBlob(f, { x, y: c.y - 150 }, f.name); objs.push(o); x += o.w + 24; }
          useStore.getState().addObjects(objs, true);
        })();
        return;
      }
      if (e.key === '=' || e.key === '+') { viewportApi.zoomBy(1.2); return; }
      if (e.key === '-') { viewportApi.zoomBy(1 / 1.2); return; }
      if (e.shiftKey && e.key === '!') { viewportApi.zoomToFit(); return; }
      if (e.shiftKey && e.key === '@') { viewportApi.zoomToSelection(); return; }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (s.selection.length) s.nudgeSelection(dx, dy);
        else {
          const cam = s.board().camera;
          s.setCamera({ ...cam, x: cam.x - dx * 40, y: cam.y - dy * 40 });
        }
        return;
      }
      const t = TOOL_KEYS[e.key.toLowerCase()];
      if (t && !e.altKey) s.setTool(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newProject, open, save, saveAs, pickImages]);
}
