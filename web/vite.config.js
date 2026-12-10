import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',                                              // works on any static host, in any folder
  server: { host: true, port: 5500, strictPort: true },    // host: phones on the same Wi-Fi can open it
  preview: { host: true, port: 5500, strictPort: true },
});
