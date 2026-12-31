import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Forward API calls to the ASP.NET backend so the browser sees one origin (no CORS setup).
    proxy: { '/api': 'http://localhost:5153' },
  },
  // Tests run against a simulated browser page.
  test: { environment: 'jsdom' },
})
