import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
	plugins: [react(), tailwindcss(), cloudflare()],
	envPrefix: ["VITE_", "TURNSTILE_SITE_KEY"],
	resolve: { alias: { "@": fileURLToPath(new URL("./src/react-app", import.meta.url)) } },
});
