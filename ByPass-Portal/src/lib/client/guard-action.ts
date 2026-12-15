/**
 * Server actions return `{ ok: false, error }` for expected failures, but the call itself can still
 * reject: no network, a timeout, a server crash, or a new deploy that no longer has the action. Wrap the
 * call so the UI always gets a result to show instead of an unhandled rejection or a stuck spinner.
 */
export const ACTION_FAILED_MESSAGE = "Couldn't reach the server. Check your connection and try again."

/** `guarded(saveThing)(args)`: the same call, but a rejected promise becomes `{ ok: false, error }`. */
/** What a failed call turns into. `field` is never set; it is declared so callers can read `result.field`. */
export type ActionFailure = { ok: false; error: string; field?: undefined }

export function guarded<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R | ActionFailure> => guardAction(action(...args))
}

export async function guardAction<T>(call: Promise<T>): Promise<T | ActionFailure> {
  try {
    return await call
  } catch (err) {
    console.error("[action] failed", err)
    return { ok: false, error: ACTION_FAILED_MESSAGE }
  }
}
