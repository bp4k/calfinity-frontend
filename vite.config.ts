/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    test: {
      // Fluent UI components render more slowly under jsdom; long page flows
      // can exceed the 5 s default when the whole suite runs in parallel.
      testTimeout: 15_000,
    },
    server: {
      proxy: {
        '^/(api(?:/|$)|oauth2/|login/oauth2/|caldav(?:/|$)|\\.well-known/caldav$)':
          {
            target: env.API_PROXY_TARGET || 'http://localhost:8080',
            changeOrigin: true,
          },
      },
    },
  }
})
