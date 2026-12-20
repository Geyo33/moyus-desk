// What the Import view needs from the outside world. The panel route builds the real one
// (Tauri commands, clipboard and dialog plugins, the draft table); tests pass fakes.
import { invoke } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { open } from '@tauri-apps/plugin-dialog';
import type { Db } from '../db/db';
import { loadSettings, saveSetting, type PendingCreate } from '../settings';
import { deleteDraft, getDraft, saveDraft } from '../topics/draftRepo';
import type { StoredDraft } from '../topics/draftRepo';
import type { TopicFile } from '../topics/library';
import { listTopics } from '../study/repo';
import { decodeTopic } from '../topics/encode';
import type { Topic } from '../topics/schema';
import { EV, type LibraryAction } from './protocol';

/** A topic the library has saved (with its progress), by the folder file name it came from. */
export type StoredCopy = { source: string; topic: Topic };

export type ImportApi = {
  readClipboard(): Promise<string>;
  /** "Open file…": the picked path, or null when cancelled. */
  pickFile(): Promise<string | null>;
  /** A dropped or picked file, with the folder's limits (2 MB, UTF-8). */
  readPath(path: string): Promise<TopicFile>;
  listFiles(): Promise<TopicFile[]>;
  /** Saved folder topics (not built-ins), whether or not their file is still there. */
  listStored(): Promise<StoredCopy[]>;
  /** Writes a new file into the topics folder; rejects if the name is taken. */
  saveFile(name: string, text: string): Promise<void>;
  /** Writes the files of a series: all of them or none. */
  saveFiles(files: { name: string; text: string }[]): Promise<void>;
  /** Replace on a shared import: overwrites and deletes folder files, all or none. */
  replaceFiles(writes: { name: string; text: string }[], deletes: string[]): Promise<void>;
  getDraft(): Promise<StoredDraft | null>;
  saveDraft(d: StoredDraft): Promise<void>;
  deleteDraft(): Promise<void>;
  copy(text: string): Promise<void>;
  /** Makes the saved file the active topic (the companion owns that). */
  study(source: string): Promise<void>;
  openLibrary(): Promise<void>;
  /** Files dropped on the panel window; returns the unlisten function. */
  onDrop(cb: (paths: string[]) => void): Promise<() => void>;
  /** The create form's values waiting for the import that saves its topic. */
  getPending(): Promise<PendingCreate | null>;
  clearPending(): Promise<void>;
};

export function tauriImportApi(db: Db): ImportApi {
  return {
    readClipboard: async () => (await readText()) ?? '',
    pickFile: async () => {
      const p = await open({ multiple: false, directory: false, filters: [{ name: 'Topic, shared file or chat reply', extensions: ['json', 'moyu', 'txt', 'md'] }] });
      return typeof p === 'string' ? p : null;
    },
    readPath: (path) => invoke<TopicFile>('read_topic_path', { path }),
    listFiles: () => invoke<TopicFile[]>('list_topic_files'),
    listStored: async () =>
      (await listTopics(db)).filter((s) => !s.source.startsWith('builtin:')).map((s) => ({ source: s.source, topic: decodeTopic(s.json) })),
    saveFile: (name, text) => invoke('save_topic_file', { name, text }),
    saveFiles: (files) => invoke('save_topic_files', { files }),
    replaceFiles: (writes, deletes) => invoke('replace_topic_files', { writes, deletes }),
    getDraft: () => getDraft(db),
    saveDraft: (d) => saveDraft(db, d, new Date()),
    deleteDraft: () => deleteDraft(db),
    copy: (text) => writeText(text),
    study: (source) => emitTo('main', EV.library, { kind: 'study', source } satisfies LibraryAction),
    openLibrary: () => invoke('open_panel', { view: 'library' }),
    getPending: async () => (await loadSettings(db)).pendingCreate,
    clearPending: async () => void (await saveSetting(db, 'pendingCreate', null)),
    onDrop: (cb) =>
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === 'drop') cb(e.payload.paths);
      }),
  };
}
