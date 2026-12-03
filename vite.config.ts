import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative base so the static build can be hosted under any path.
  base: './',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
  },
});
