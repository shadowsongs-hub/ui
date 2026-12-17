/**
 * A Tailwind utility that only the chat package uses (Thread.tsx, the chat viewport). A built
 * stylesheet holds it only when the app's Tailwind scan reaches the chat package's files.
 */
export const CHAT_ONLY_CLASS = "overscroll-contain";

/** The problems with a built app stylesheet. Empty when it has `.prose` and the chat-only class. */
export function chatCssProblems(css: string): string[] {
  const problems: string[] = [];
  if (!/\.prose(?![\w-])/.test(css)) {
    problems.push(
      'no .prose rule. Either the @plugin "@tailwindcss/typography" line is missing, or the chat package\'s classes did not reach the built CSS.',
    );
  }
  if (!css.includes(`.${CHAT_ONLY_CLASS}`)) {
    problems.push(
      `no .${CHAT_ONLY_CLASS} rule. The chat package's classes did not reach the built CSS (check the @source line).`,
    );
  }
  return problems;
}
