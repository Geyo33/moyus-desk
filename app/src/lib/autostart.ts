// Launch at startup: the OS registration (Windows Run key) is the truth, not a stored setting.
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';

export type AutostartApi = {
  /** False in dev builds: registering would point Windows at the dev executable. */
  supported: boolean;
  isEnabled(): Promise<boolean>;
  set(on: boolean): Promise<void>;
};

export function tauriAutostart(dev: boolean): AutostartApi {
  if (dev) {
    return {
      supported: false,
      isEnabled: async () => false,
      set: async () => {
        throw new Error('launch at startup is for release builds');
      },
    };
  }
  return { supported: true, isEnabled, set: (on) => (on ? enable() : disable()) };
}
