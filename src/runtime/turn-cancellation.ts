/** Longest wait for an agent to handle `session/cancel` before it is killed. */
export const TURN_CANCEL_GRACE_MS = 1_000;

export type TurnCancellation = {
  /** Aborts once the run is being stopped. */
  signal: AbortSignal;
  /** Marks `turn` as the one `cancel` has to stop, and returns it unchanged. */
  trackTurn: <T>(
    turn: Promise<T>,
    sendCancel: () => Promise<void>,
  ) => Promise<T>;
  /** Asks the agent to stop its current turn and resolves when the turn has settled. */
  cancel: () => Promise<void>;
};

const ignore = (): void => {};

export function createTurnCancellation(): TurnCancellation {
  const controller = new AbortController();
  let activeTurn:
    { settled: Promise<void>; sendCancel: () => Promise<void> } | undefined;

  return {
    signal: controller.signal,
    trackTurn(turn, sendCancel) {
      const current = { settled: turn.then(ignore, ignore), sendCancel };
      activeTurn = current;
      void current.settled.then(() => {
        if (activeTurn === current) {
          activeTurn = undefined;
        }
      });
      return turn;
    },
    async cancel() {
      const turn = activeTurn;
      // Sent before the abort, so the agent hears about it before it gets
      // "cancelled" answers to its permission requests.
      const sent = turn?.sendCancel().catch(ignore);
      controller.abort();
      await sent;
      await turn?.settled;
    },
  };
}

/** Runs `cancel`, but resolves after the grace period at the latest. */
export async function cancelWithinGrace(
  cancel: () => Promise<void>,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const graceEnded = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TURN_CANCEL_GRACE_MS);
  });

  try {
    await Promise.race([cancel().catch(ignore), graceEnded]);
  } finally {
    clearTimeout(timer);
  }
}
