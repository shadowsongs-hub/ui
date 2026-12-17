import { playwright } from "@vitest/browser-playwright";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

const BROWSER_TESTS = "**/*.browser.test.tsx";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          setupFiles: ["./vitest.setup.ts"],
          exclude: [
            "**/node_modules/**",
            "**/dist/**",
            "playground/**",
            ".playground/**",
            ".smoke/**",
            BROWSER_TESTS,
          ],
        },
      },
      {
        // Real-browser layout tests. jsdom has no layout, so widths are measured in Chromium.
        plugins: [tailwindcss()],
        test: {
          name: "browser",
          include: [BROWSER_TESTS],
          setupFiles: ["./vitest.setup.ts"],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
