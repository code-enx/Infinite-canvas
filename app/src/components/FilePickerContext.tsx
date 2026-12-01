import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { FilePickerDialog } from './FilePickerDialog';

export type FilePickerMode = 'open-project' | 'save-project' | 'open-images' | 'save-image';

export interface FilePickerRequest {
  id: number;
  mode: FilePickerMode;
  suggestedName?: string;
}

type FilePickerContextValue = {
  requestFilePicker(mode: FilePickerMode, suggestedName?: string): Promise<string[] | null>;
  pickImages(): Promise<File[] | null>;
  saveImageFile(dataUrl: string, suggestedName: string): Promise<string | null>;
};

const FilePickerContext = createContext<FilePickerContextValue | null>(null);

export function FilePickerProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<FilePickerRequest | null>(null);
  const pending = useRef<((paths: string[] | null) => void) | null>(null);
  const nextId = useRef(0);

  const requestFilePicker = useCallback((mode: FilePickerMode, suggestedName?: string) => {
    if (!window.icDesktop) return Promise.resolve(null);
    if (pending.current) pending.current(null);
    return new Promise<string[] | null>((resolve) => {
      pending.current = resolve;
      setRequest({ id: ++nextId.current, mode, suggestedName });
    });
  }, []);

  const finish = useCallback((paths: string[] | null) => {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(paths);
  }, []);

  const pickImages = useCallback(async (): Promise<File[] | null> => {
    if (!window.icDesktop) return null;
    const paths = await requestFilePicker('open-images');
    if (!paths?.length) return [];
    const files: File[] = [];
    for (const path of paths) {
      try {
        const image = await window.icDesktop.readImageFile(path);
        const response = await fetch(image.dataUrl);
        if (!response.ok) throw new Error(`Could not read ${image.name}`);
        const blob = await response.blob();
        files.push(new File([blob], image.name, { type: image.mime }));
      } catch (e) {
        window.alert(`Could not add image:\n${String((e as Error).message ?? e)}`);
      }
    }
    return files;
  }, [requestFilePicker]);

  const saveImageFile = useCallback(async (dataUrl: string, suggestedName: string): Promise<string | null> => {
    if (!window.icDesktop) return null;
    const paths = await requestFilePicker('save-image', suggestedName);
    const path = paths?.[0];
    if (!path) return null;
    try {
      await window.icDesktop.writeDataUrl(path, dataUrl);
      return path;
    } catch (e) {
      window.alert(`Could not save image:\n${String((e as Error).message ?? e)}`);
      return null;
    }
  }, [requestFilePicker]);

  const value = useMemo(() => ({ requestFilePicker, pickImages, saveImageFile }), [requestFilePicker, pickImages, saveImageFile]);

  return (
    <FilePickerContext.Provider value={value}>
      {children}
      {request && <FilePickerDialog key={request.id} request={request} onResolve={finish} />}
    </FilePickerContext.Provider>
  );
}

export function useFilePicker() {
  const value = useContext(FilePickerContext);
  if (!value) throw new Error('useFilePicker must be used inside FilePickerProvider');
  return value;
}
