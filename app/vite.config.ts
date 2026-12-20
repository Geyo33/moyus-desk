import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [sveltekit(), svelteTesting()],
  // Dev only: every package the pages import, bundled up front. Without this, after its cache is
  // rebuilt Vite finds them as pages load, re-bundles and reloads every page: the companion
  // blinks and the panel's ready message is lost (blank library). Add new packages here.
  optimizeDeps: {
    include: [
      '@tauri-apps/api/app',
      '@tauri-apps/api/core',
      '@tauri-apps/api/event',
      '@tauri-apps/api/webview',
      '@tauri-apps/api/window',
      '@tauri-apps/plugin-sql',
      'pixi.js',
      'pixi.js/unsafe-eval',
      'zod',
      '@tauri-apps/plugin-clipboard-manager',
      '@tauri-apps/plugin-dialog',
      '@tauri-apps/plugin-autostart',
      '@tauri-apps/plugin-opener',
    ],
  },
  // Tauri: keep Rust errors visible, fixed port, don't watch src-tauri.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || '127.0.0.1',
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
