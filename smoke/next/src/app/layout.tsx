import { resolveThemeConfig, themeInitScript } from "@shadowsongs-hub/ui/theme";
import type { ReactNode } from "react";

import "./globals.css";

// Sets the stored theme before the first paint, so it does not flash.
const themeConfig = { storagePrefix: "smoke" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript(resolveThemeConfig(themeConfig)) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
