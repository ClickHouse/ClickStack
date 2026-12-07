/** Server-side ClickHouse max_execution_time for MCP tool queries. */
export const MCP_QUERY_MAX_EXECUTION_SEC = 30;

/** Default wall-clock budget for a whole MCP tool call. */
export const MCP_TOOL_TIMEOUT_MS = MCP_QUERY_MAX_EXECUTION_SEC * 1000;

/**
 * Extra time past a deadline to wait for ClickHouse to return its own clean
 * timeout, or for work to wind down after its signal aborts.
 */
export const MCP_TIMEOUT_GRACE_MS = 2_000;

export type TimeoutOutcome<T> =
  | { timedOut: false; value: T }
  | { timedOut: true };

const TIMED_OUT = Symbol('timedOut');

/**
 * Run `work` under a wall-clock budget. At `timeoutMs` the signal handed to
 * `work` aborts; `graceMs` later the call stops waiting and reports a timeout.
 * Work that settles inside the grace window keeps its result, so it can
 * return partial output once it sees the abort. A rejection after the abort
 * counts as a timeout. The signal also aborts on every exit so no query
 * outlives the call.
 */
export async function runWithTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  { timeoutMs, graceMs = 0 }: { timeoutMs: number; graceMs?: number },
): Promise<TimeoutOutcome<T>> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<typeof TIMED_OUT>(resolve => {
    timer = setTimeout(() => {
      if (graceMs <= 0) {
        // Settle before aborting so a result produced by an abort listener
        // cannot win the race and be reported as success.
        resolve(TIMED_OUT);
        controller.abort();
        return;
      }
      controller.abort();
      timer = setTimeout(() => resolve(TIMED_OUT), graceMs);
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([work(controller.signal), deadline]);
    return result === TIMED_OUT
      ? { timedOut: true }
      : { timedOut: false, value: result };
  } catch (e) {
    if (controller.signal.aborted) return { timedOut: true };
    throw e;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/**
 * Raised by `withDeadline` both when started work overruns the deadline and
 * when the deadline has already passed before the work could start.
 */
export class DeadlineExceededError extends Error {
  constructor() {
    super('Query exceeded the batch wall-clock deadline');
    this.name = 'DeadlineExceededError';
  }
}

/**
 * Run `startWork` under a SHARED absolute deadline (epoch millis) — every item
 * in a batch passes the same `deadlineAt`, making the budget whole-call.
 *
 * `startWork` is a thunk, not an already-started promise, so the deadline is
 * checked BEFORE the query is issued: once the budget is spent, items a queue
 * schedules during the drain fail fast without touching ClickHouse.
 *
 * Work that did start runs under `runWithTimeout`: at the deadline its query
 * is cancelled and the call rejects with `DeadlineExceededError`.
 */
export async function withDeadline<T>(
  startWork: (signal: AbortSignal) => Promise<T>,
  deadlineAt: number,
): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) {
    throw new DeadlineExceededError();
  }
  const outcome = await runWithTimeout(startWork, { timeoutMs: remaining });
  if (outcome.timedOut) {
    throw new DeadlineExceededError();
  }
  return outcome.value;
}

export type QueryBudget = {
  /** Aborts at the deadline plus grace, for a query stalled past its server-side cap. */
  signal: AbortSignal;
  /**
   * max_execution_time for the next query: the whole seconds left, minus
   * `reserveMs` held back for queries that must still run after it.
   */
  maxExecutionSec: (reserveMs?: number) => number;
  /**
   * Limits for a query that must leave `reserveMs` for later ones. The signal
   * also aborts at the server cap, so a query stalled on the network can't
   * eat into the reserve either.
   */
  reserving: (reserveMs: number) => {
    maxExecutionSec: number;
    signal: AbortSignal;
  };
};

/**
 * One budget for a tool that runs queries one after another, so the chain as
 * a whole fits MCP_TOOL_TIMEOUT_MS instead of each query getting the full
 * MCP_QUERY_MAX_EXECUTION_SEC and the call outliving the client's patience.
 */
export function createQueryBudget(
  timeoutMs: number = MCP_TOOL_TIMEOUT_MS,
): QueryBudget {
  const deadlineAt = Date.now() + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs + MCP_TIMEOUT_GRACE_MS);
  const maxExecutionSec = (reserveMs = 0) =>
    // ClickHouse reads 0 as "no limit", so never go below one second.
    Math.min(
      MCP_QUERY_MAX_EXECUTION_SEC,
      Math.max(1, Math.floor((deadlineAt - Date.now() - reserveMs) / 1000)),
    );
  return {
    signal,
    maxExecutionSec,
    reserving: reserveMs => {
      const sec = maxExecutionSec(reserveMs);
      return {
        maxExecutionSec: sec,
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(sec * 1000 + MCP_TIMEOUT_GRACE_MS),
        ]),
      };
    },
  };
}
