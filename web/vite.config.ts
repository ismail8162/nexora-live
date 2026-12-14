/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // host: true lets a phone on the same Wi-Fi open the dev server for quick UI checks
  server: { host: true },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
