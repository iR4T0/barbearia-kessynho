import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  // Navegadores de Smart TV / TV Box costumam ser antigos: gera JS compatível.
  build: { target: ['es2019', 'chrome70', 'safari12', 'firefox68'] },
});
