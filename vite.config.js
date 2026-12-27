import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Set VITE_HTTPS=true to serve https://localhost:5173, which Plaid requires as the
  // OAuth redirect URI for many real banks in production.
  const https = env.VITE_HTTPS === 'true';
  const api = `http://127.0.0.1:${env.PORT || 4000}`;

  return {
    plugins: [react(), ...(https ? [basicSsl()] : [])],
    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: api } },
    },
    preview: {
      host: 'localhost',
      proxy: { '/api': { target: api } },
    },
  };
});
