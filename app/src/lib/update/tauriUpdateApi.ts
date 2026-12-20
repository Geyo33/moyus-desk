// The updater commands in src-tauri/src/updates.rs.
import { getVersion } from '@tauri-apps/api/app';
import { Channel, invoke } from '@tauri-apps/api/core';
import type { UpdateApi } from './updates';

export function tauriUpdateApi(dev: boolean): UpdateApi {
  return {
    supported: !dev,
    version: getVersion,
    check: () => invoke<string | null>('update_check'),
    download: (onPct) => {
      const onProgress = new Channel<number>();
      onProgress.onmessage = onPct;
      return invoke<string | null>('update_download', { onProgress });
    },
    install: () => invoke('update_install'),
  };
}
