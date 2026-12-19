import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Vitest reads this block. jsdom gives the tests a browser-like `window`,
  // `document` and `localStorage`; the setup file adds the DOM matchers
  // (toBeInTheDocument, toBeDisabled, ...) and clears storage between tests.
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
  },
})
