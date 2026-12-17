/**
 * Rewrites relative `.ts` and `.tsx` specifiers to `.js` in the `.d.ts` files under a build output
 * directory. tsc rewrites these only in the emitted `.js` files, so the declarations would point at
 * files that do not exist in the package.
 *
 * Usage: tsx scripts/rewrite-dts-extensions.ts <dist-dir>
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SPECIFIER = /(["'])(\.{1,2}\/[^"']+?)\.tsx?\1/g;

/** Returns every `.d.ts` file under dir, recursively. */
function declarationFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return declarationFiles(path);
    return name.endsWith(".d.ts") ? [path] : [];
  });
}

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: tsx scripts/rewrite-dts-extensions.ts <dist-dir>");
  process.exit(2);
}

let rewritten = 0;
for (const file of declarationFiles(dir)) {
  const before = readFileSync(file, "utf8");
  const after = before.replace(SPECIFIER, (_match, quote: string, path: string) => `${quote}${path}.js${quote}`);
  if (after !== before) {
    writeFileSync(file, after);
    rewritten += 1;
  }
}
console.log(`Rewrote relative extensions in ${rewritten} declaration file(s) under ${dir}.`);
