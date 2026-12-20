// Share… in the library: builds the .moyu file from the topics folder and saves it
// where the user picks. Runs in the panel window, which owns the Save dialog.
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import type { TopicFile } from '../topics/library';
import { buildExport, type ExportTarget } from '../topics/share';

export type ShareApi = {
  listFiles(): Promise<TopicFile[]>;
  /** The Save dialog: the chosen path, or null when cancelled. */
  pickSavePath(defaultName: string): Promise<string | null>;
  writeShare(path: string, text: string): Promise<void>;
};

export function tauriShareApi(): ShareApi {
  return {
    listFiles: () => invoke<TopicFile[]>('list_topic_files'),
    pickSavePath: async (defaultPath) => (await save({ defaultPath, filters: [{ name: "Moyu's Desk topic", extensions: ['moyu'] }] })) ?? null,
    writeShare: (path, text) => invoke('write_share_file', { path, text }),
  };
}

/** Exports and returns the library message (`ok`: it worked), or null when the dialog was cancelled. */
export async function exportTopic(api: ShareApi, target: ExportTarget): Promise<{ text: string; ok: boolean } | null> {
  const r = await buildExport(target, await api.listFiles());
  if (!r.ok) return { text: r.error, ok: false };
  const path = await api.pickSavePath(r.defaultName);
  if (!path) return null;
  try {
    await api.writeShare(path, r.text);
  } catch (e) {
    return { text: `Couldn't share: ${e}`, ok: false };
  }
  return { text: `Shared: ${path.split(/[\\/]/).pop()}`, ok: true };
}
