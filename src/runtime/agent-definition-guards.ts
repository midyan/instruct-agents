import { InvalidAgentDefinitionError } from "./errors.js";
import { getJevResponseOptionsValidationError } from "./jev-response-schema.js";

/** Minimal definition shape for JEV / schema field exclusivity checks. */
export type AgentDefinitionGuardShape = {
  vendor: string;
  responseSchema?: unknown;
  responseOptions?: unknown;
};

export type AgentDefinitionGuardPhase = "caller" | "runtime";

/**
 * Ensures JEV definitions use `responseOptions` only at definition time, and
 * that runtime definitions keep valid `responseOptions` / `responseSchema` pairs.
 */
export function assertExclusiveSchemaFields(
  definition: AgentDefinitionGuardShape,
  phase: AgentDefinitionGuardPhase = "caller",
): void {
  const hasOptions = definition.responseOptions !== undefined;
  const hasSchema = definition.responseSchema !== undefined;

  if (definition.vendor === "jev") {
    const optionsError = getJevResponseOptionsValidationError(
      definition.responseOptions,
    );
    if (optionsError !== null) {
      throw new InvalidAgentDefinitionError(optionsError);
    }

    if (phase === "caller") {
      if (hasSchema) {
        throw new InvalidAgentDefinitionError(
          "JEV definitions must use responseOptions, not responseSchema",
        );
      }
      return;
    }

    if (!hasSchema) {
      throw new InvalidAgentDefinitionError(
        "JEV runtime definitions require responseSchema derived from responseOptions",
      );
    }
    return;
  }

  if (hasOptions) {
    throw new InvalidAgentDefinitionError(
      'responseOptions is only valid when vendor is "jev"',
    );
  }
  if (!hasSchema) {
    throw new InvalidAgentDefinitionError(
      "Non-JEV definitions require responseSchema",
    );
  }
}
