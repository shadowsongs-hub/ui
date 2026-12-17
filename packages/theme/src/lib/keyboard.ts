/**
 * Keyboard helpers for the theme menu's rows and mode control. Pure: the menu passes the key,
 * and the row count where it applies.
 */

/** The row step for an arrow key: 1 for down, -1 for up, null for any other key. */
export function rowStep(key: string): 1 | -1 | null {
  if (key === "ArrowDown") return 1;
  if (key === "ArrowUp") return -1;
  return null;
}

/**
 * The row index one step from `current`. The list wraps at both ends. When no row is current
 * (-1), a step down goes to the first row and a step up to the last. An empty list returns -1.
 */
export function stepIndex(current: number, step: 1 | -1, count: number): number {
  if (count === 0) return -1;
  if (current < 0 || current >= count) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
}

/**
 * The mode control step for a key: 1 for ArrowRight, -1 for ArrowLeft, "first" for Home, "last"
 * for End, null for any other key. Up and Down are null: they move through the theme rows.
 */
export function modeStep(key: string): 1 | -1 | "first" | "last" | null {
  if (key === "ArrowRight") return 1;
  if (key === "ArrowLeft") return -1;
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}
