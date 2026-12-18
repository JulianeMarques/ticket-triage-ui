import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    // GitHub Pages serves this project from /ticket-triage-ui/.
    base: '/ticket-triage-ui/',
    plugins: [react()],
});
