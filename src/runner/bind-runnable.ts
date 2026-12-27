import {
  buildInputTaskPrompt,
  buildNoInputTaskPrompt,
} from "../runtime/build-prompt.js";
import { parseStructuredResponse } from "../runtime/parse-structured-response.js";
import type {
  InputStructuredAgent,
  NoInputStructuredAgent,
  StructuredAgentDefinition,
} from "../runtime/types.js";
import type { z } from "zod";
import { runnable, type Definition } from "./core.js";
import { defaultFileRunStore } from "./file-store.js";
import type { Runnable } from "./interface.js";
import { localAgentRunner } from "./local-runner.js";

function toDefinition<TIn, TOut>(
  definition: StructuredAgentDefinition<TIn, TOut>,
  hasInput: boolean,
): Definition<TIn, TOut> {
  const responseSchema = definition.responseSchema as z.ZodType<TOut>;
  return {
    vendor: definition.vendor,
    model: definition.model,
    cwd: definition.cwd,
    reasoningEffort: definition.reasoningEffort,
    modelContextWindow: definition.modelContextWindow,
    defaultTimeoutMs: definition.defaultTimeoutMs,
    prompt: hasInput
      ? (input: TIn) =>
          buildInputTaskPrompt(
            (definition as { prompt: string | ((i: TIn) => string) }).prompt,
            input,
          )
      : () =>
          buildNoInputTaskPrompt(
            (definition as { prompt: string | (() => string) }).prompt,
          ),
    parse: (text: string) => {
      const parsed = parseStructuredResponse(text, responseSchema);
      if (!parsed.ok) {
        throw new Error(parsed.failure);
      }
      return parsed.data;
    },
  };
}

export type RunnableAgentMethods<TIn, TOut> = Pick<
  Runnable<TIn, TOut>,
  "run" | "launch" | "attach"
>;

export function bindRunnableAgent<TIn, TOut>(
  agent: InputStructuredAgent<TIn, TOut> | NoInputStructuredAgent<TOut>,
  definition: StructuredAgentDefinition<TIn, TOut>,
  hasInput: boolean,
  localRunnerOptions?: {
    fixtureScriptPath?: string;
    fixtureArgs?: string[];
  },
): void {
  const def = toDefinition(definition, hasInput);
  const defaultRunner = localAgentRunner(definition, localRunnerOptions);
  const bound = runnable(def, {}, defaultFileRunStore(), defaultRunner);

  Object.assign(agent, {
    run: bound.run.bind(bound),
    launch: bound.launch.bind(bound),
    attach: bound.attach.bind(bound),
  } as RunnableAgentMethods<TIn, TOut>);
}
