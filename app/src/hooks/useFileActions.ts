import { useCallback } from 'react';
import { currentProjectJson, useStore } from '../store/useStore';
import { ProjectFormatError } from '../model/document';

/** New / Open / Save / Save-as wired to the platform layer, with "never lose work" guards. */
export function useFileActions() {
  const confirmDiscard = () => {
    const s = useStore.getState();
    if (!s.dirty) return true;
    return window.confirm('You have unsaved changes. Discard them? (An autosave recovery copy is kept until you save or create another project.)');
  };

  const newProject = useCallback(() => {
    if (!confirmDiscard()) return;
    useStore.getState().newProject();
  }, []);

  const open = useCallback(async () => {
    const s = useStore.getState();
    if (!confirmDiscard()) return;
    const r = await s.platform.open();
    if (r.cancelled) return;
    try {
      s.loadProjectFromJson(r.json, r.location);
      s.setToast(`Opened ${r.location.split('/').pop()}`);
    } catch (e) {
      const msg = e instanceof ProjectFormatError ? e.message : `Could not open file: ${String(e)}`;
      window.alert(msg);
    }
  }, []);

  const saveAs = useCallback(async () => {
    const s = useStore.getState();
    const r = await s.platform.saveAs(currentProjectJson(), s.project.name.replace(/[^\w\- ]+/g, '').trim() || 'project');
    if (r.cancelled) return false;
    s.markSaved(r.location);
    s.setToast(`Saved ${r.location.split('/').pop()}`);
    return true;
  }, []);

  const save = useCallback(async () => {
    const s = useStore.getState();
    if (!s.location) return saveAs();
    try {
      await s.platform.save(s.location, currentProjectJson());
      s.markSaved(s.location);
      s.setToast('Saved');
      return true;
    } catch (e) {
      // Browser mode after a restart: we know the file name but no longer hold its handle → ask once.
      if ((e as Error).name === 'NoFileHandle') return saveAs();
      window.alert(`Save failed: ${String(e)}. Your work is still in memory and in the autosave copy — try Save As.`);
      return false;
    }
  }, [saveAs]);

  return { newProject, open, save, saveAs };
}
