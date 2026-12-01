import { useCallback } from 'react';
import { currentProjectJson, useStore, type RecentProject } from '../store/useStore';
import { ProjectFormatError } from '../model/document';
import { useFilePicker } from '../components/FilePickerContext';
import type { OpenResult } from '../platform';

/** New / Open / Save / Save-as wired to the platform layer, with "never lose work" guards. */
export function useFileActions() {
  const { requestFilePicker } = useFilePicker();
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
    let r: OpenResult;
    if (s.platform.kind === 'electron') {
      const paths = await requestFilePicker('open-project');
      if (!paths?.[0]) return;
      const json = await s.platform.readLocation(paths[0]);
      if (json === null) {
        window.alert(`Could not read ${paths[0]}. Check that the file still exists and is accessible.`);
        return;
      }
      r = { json, location: paths[0], cancelled: false };
    } else {
      r = await s.platform.open();
    }
    if (r.cancelled || !confirmDiscard()) return;
    try {
      s.loadProjectFromJson(r.json, r.location);
      s.setToast(`Opened ${r.location.split('/').pop()}`);
    } catch (e) {
      const msg = e instanceof ProjectFormatError ? e.message : `Could not open file: ${String(e)}`;
      window.alert(msg);
    }
  }, [requestFilePicker]);

  /** Open an entry from the start screen's recent list. */
  const openRecent = useCallback(async (r: RecentProject) => {
    const s = useStore.getState();
    if (s.location === r.location && !s.showHome) return;
    // Read first, ask about unsaved work second: a missing file should never cost a "discard?" prompt.
    const json = await s.platform.readLocation(r.location);
    if (json === null) {
      if (window.confirm(`"${r.name}" could not be opened — the file may have been moved or deleted.\n\nRemove it from the recent list?`)) s.forgetRecent(r.location);
      return;
    }
    if (s.location !== r.location && !confirmDiscard()) return;
    try {
      s.loadProjectFromJson(json, r.location);
      s.setToast(`Opened ${r.name}`);
    } catch (e) {
      const msg = e instanceof ProjectFormatError ? e.message : `Could not open file: ${String(e)}`;
      window.alert(msg);
    }
  }, []);

  const saveAs = useCallback(async () => {
    const s = useStore.getState();
    const suggestedName = s.project.name.replace(/[^\w\- ]+/g, '').trim() || 'project';
    if (s.platform.kind === 'electron') {
      const paths = await requestFilePicker('save-project', suggestedName);
      const location = paths?.[0];
      if (!location) return false;
      try {
        await s.platform.save(location, currentProjectJson());
        s.markSaved(location);
        s.setToast(`Saved ${location.split('/').pop()}`);
        return true;
      } catch (e) {
        window.alert(`Save failed: ${String((e as Error).message ?? e)}. Your work is still in memory and autosave — try Save As again.`);
        return false;
      }
    }
    const r = await s.platform.saveAs(currentProjectJson(), suggestedName);
    if (r.cancelled) return false;
    s.markSaved(r.location);
    s.setToast(`Saved ${r.location.split('/').pop()}`);
    return true;
  }, [requestFilePicker]);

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

  return { newProject, open, openRecent, save, saveAs };
}
