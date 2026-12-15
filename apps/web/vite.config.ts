import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const envDir = fileURLToPath(new URL('.', import.meta.url));

function getProxyTarget(mode: string) {
  const { API_PROXY_TARGET = 'http://127.0.0.1:3000' } = loadEnv(
    mode,
    envDir,
    'API_PROXY_TARGET',
  );
  const url = URL.parse(API_PROXY_TARGET);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('API_PROXY_TARGET must be an HTTP(S) origin.');
  }
  return url.origin;
}

export default defineConfig(({ command, mode }) => ({
  plugins: [vue()],
  envDir,
  envPrefix: [],
  build: {
    manifest: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy:
      command === 'serve'
        ? {
            // Keep the browser's Host so Nest can verify same-origin writes.
            '/api': { target: getProxyTarget(mode), changeOrigin: false },
          }
        : undefined,
  },
}));
