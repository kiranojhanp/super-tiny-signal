/**
 * Errors raised by the reactive runtime and async helpers.
 *
 * A stable `code` lets callers recover without matching message text, which
 * also keeps the check working across copies of the library.
 */
export class ReactiveError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ReactiveError";
    this.code = code;
  }
}

/**
 * True for the errors that mean the graph or a delivery loop is in an invalid
 * state. These propagate through the host error handler; ordinary effect
 * failures are logged and isolated.
 */
export function isCycleError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return (
    code === "CYCLE" ||
    code === "EFFECT_FLUSH" ||
    code === "LISTENER_FLUSH"
  );
}
