import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// Listen on all interfaces so `npm run dev` / `npm run preview` are reachable from the LAN (TVs, phones).
	server: { host: true },
	preview: { host: true }
});
