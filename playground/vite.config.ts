import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// The ui package is installed from its packed tarball (`pnpm playground` installs it into .playground/).
import { resolveThemeConfig, themeInitScript } from "@shadowsongs-hub/ui/theme";

/** Puts the init script in <head>, so the stored theme paints before the app loads. */
function themeInit(): Plugin {
  const script = themeInitScript(resolveThemeConfig({ storagePrefix: "playground" }));
  return {
    name: "theme-init",
    transformIndexHtml: () => [{ tag: "script", children: script, injectTo: "head-prepend" }],
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), themeInit()],
  resolve: {
    // Same alias as tsconfig.json.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
});
