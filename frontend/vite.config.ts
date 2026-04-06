import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load env file based on `mode`: .env, .env.local (always), .env.dev, .env.prod
  const env = loadEnv(mode, process.cwd(), '');
  // In development mode (npm run dev), proxy /api to local backend
  const isLocal = mode === 'development';

  return {
    plugins: [react()],

    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },

    define: {
      // Expose build-time env to app code
      __APP_ENV__: JSON.stringify(env.VITE_APP_ENV ?? mode),
    },

    server: {
      port: 5173,
      // In local mode, proxy /api to the Express backend
      ...(isLocal && {
        proxy: {
          '/api': {
            target: 'http://localhost:3001',
            changeOrigin: true,
            rewrite: (p) => p.replace(/^\/api/, ''),
          },
        },
      }),
    },

    build: {
      outDir: 'dist',
      sourcemap: mode !== 'prod',
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            router: ['react-router-dom'],
            query: ['@tanstack/react-query'],
            editor: ['@monaco-editor/react'],
          },
        },
      },
    },
  };
});
