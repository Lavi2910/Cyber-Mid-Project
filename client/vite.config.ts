import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The repo's one .env lives in the root folder. In Docker the values come from compose instead.
const ENV_DIR = '..';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ENV_DIR, '');
  return {
    plugins: [react()],
    envDir: ENV_DIR,
    server: {
      // 0.0.0.0 so the dev server is reachable from outside the Docker container.
      host: true,
      port: Number(env.CLIENT_PORT),
      strictPort: true,
    },
  };
});
