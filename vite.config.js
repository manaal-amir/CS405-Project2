import { defineConfig } from 'vite';
// Top-level await is used in main.js (renderer.init()), so target a modern browser.
export default defineConfig({ build: { target: 'esnext' } });