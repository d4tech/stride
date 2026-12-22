// One error type for every Stride script: a stable code the skill can branch on,
// a plain message, and the fix to tell the user.

export class StrideError extends Error {
  readonly code: string;
  readonly hint: string;
  /** Extra data for the skill, e.g. the candidates when a task name is ambiguous. */
  readonly details: Record<string, unknown> | undefined;

  constructor(code: string, message: string, hint = "", details?: Record<string, unknown>) {
    super(message);
    this.name = "StrideError";
    this.code = code;
    this.hint = hint;
    this.details = details;
  }

  toJSON(): Record<string, unknown> {
    return { ok: false, code: this.code, message: this.message, hint: this.hint, ...(this.details ? { details: this.details } : {}) };
  }
}

/** Print a JSON result on stdout. Scripts speak JSON so the skill can read them. */
export function emit(result: unknown): void {
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

/**
 * Run a script's main function. A StrideError becomes `{ ok: false, code, message, hint }`
 * on stdout and exit code 1. Anything else is a bug: print its message (never an object
 * dump, which could carry secrets) and exit 2.
 */
export async function runMain(main: () => unknown | Promise<unknown>): Promise<void> {
  try {
    const result = await main();
    if (result !== undefined) emit(result);
  } catch (err) {
    if (err instanceof StrideError) {
      emit(err.toJSON());
      process.exitCode = 1;
    } else {
      const message = err instanceof Error ? err.message : String(err);
      emit({ ok: false, code: "internal_error", message, hint: "This is a bug in the script. Please report it." });
      process.exitCode = 2;
    }
  }
}
