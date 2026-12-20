// What the Create view needs from the outside world. The panel route builds the real one; tests pass fakes.
import { invoke } from '@tauri-apps/api/core';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Db } from '../db/db';
import { saveSetting, type PendingCreate, type SavedForm } from '../settings';

export type CreateApi = {
  /** Writes the prompt to the clipboard (never reads it). */
  copy(text: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  saveForm(f: SavedForm): Promise<void>;
  savePending(p: PendingCreate): Promise<void>;
  /** Forgets a prompt copied earlier (Start over on the resume screen). */
  clearPending(): Promise<void>;
  openImport(): Promise<void>;
  openLibrary(): Promise<void>;
};

export function tauriCreateApi(db: Db): CreateApi {
  return {
    copy: (text) => writeText(text),
    openUrl: (url) => openUrl(url),
    saveForm: async (f) => void (await saveSetting(db, 'createForm', f)),
    savePending: async (p) => void (await saveSetting(db, 'pendingCreate', p)),
    clearPending: async () => void (await saveSetting(db, 'pendingCreate', null)),
    openImport: () => invoke('open_panel', { view: 'import' }),
    openLibrary: () => invoke('open_panel', { view: 'library' }),
  };
}
