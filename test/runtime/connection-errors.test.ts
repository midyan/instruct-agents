import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  AgentConnectionError,
  Composer,
  runStructuredAgent,
  type RunStructuredAgentOptions,
} from "../../src/runtime/index.js";
import { fixturePath } from "../helpers/fixtures.js";

const definition = {
  cwd: process.cwd(),
  vendor: Composer.vendor,
  model: Composer.model.composer25,
  prompt: "Return structured success.",
  responseSchema: z.object({ ok: z.boolean() }),
  defaultTimeoutMs: 60_000,
};

async function runFailure(
  fixture: string,
  options?: RunStructuredAgentOptions,
): Promise<unknown> {
  return runStructuredAgent(definition, "task", {
    onLog: () => {},
    trace: false,
    process: { command: process.execPath, args: [fixturePath(fixture)] },
    ...options,
  }).then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("lost agent connections", () => {
  // An adapter that exits at once can also fail the first write, for example with EPIPE.
  it.each([
    { fixture: "die-mid-prompt.mjs", message: /^ACP connection closed$/ },
    { fixture: "exit-on-start.mjs", message: /closed|EPIPE|ECONNRESET/ },
  ])(
    "rejects with AgentConnectionError when $fixture closes the connection",
    async ({ fixture, message }) => {
      const error = await runFailure(fixture);

      expect(error).toBeInstanceOf(AgentConnectionError);
      expect(error).toMatchObject({
        message: expect.stringMatching(message),
        cause: expect.any(Error),
      });
    },
  );

  it("leaves errors from callbacks unchanged", async () => {
    const callbackError = new Error("ACP connection closed");

    expect(
      await runFailure("structured-success.mjs", {
        onSessionStarted: () => {
          throw callbackError;
        },
      }),
    ).toBe(callbackError);
  });
});
