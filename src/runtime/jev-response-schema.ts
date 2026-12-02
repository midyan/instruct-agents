import { z } from "zod";

/** Non-empty tuple of option labels for JEV `next`. */
export type JevResponseOptions = readonly [string, ...string[]];

/**
 * Returns an error message when `value` is not a valid JEV `responseOptions`
 * list (non-empty, unique, non-empty strings), or `null` when valid.
 */
export function getJevResponseOptionsValidationError(
  value: unknown,
): string | null {
  if (!Array.isArray(value) || value.length === 0) {
    return "JEV definitions require a non-empty responseOptions array";
  }

  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") {
      return "JEV responseOptions must contain only strings";
    }
    if (entry.length === 0) {
      return "JEV responseOptions must not contain empty strings";
    }
    if (seen.has(entry)) {
      return `JEV responseOptions must not contain duplicate labels (duplicate: "${entry}")`;
    }
    seen.add(entry);
  }

  return null;
}

/**
 * Fixed JEV decision output: selected option + calibrated confidence in [0, 1].
 * Confidence is the probability of the selected `next` label (see H11-114 shim).
 */
export type JevDecision<
  TOptions extends JevResponseOptions = JevResponseOptions,
> = {
  next: TOptions[number];
  confidence: number;
};

/**
 * Builds the fixed Zod schema for JEV structured turns.
 *
 * The enforce loop embeds this schema (including the `next` enum) in the initial
 * prompt; when `responseOptions` are also passed through, the prompt lists the
 * allowed `next` labels explicitly for the model.
 */
export function buildJevResponseSchema<const T extends JevResponseOptions>(
  responseOptions: T,
) {
  return z.object({
    next: z.enum(responseOptions),
    confidence: z.number().min(0).max(1),
  });
}

export type JevResponseSchema<T extends JevResponseOptions> = ReturnType<
  typeof buildJevResponseSchema<T>
>;

export type JevResponse<T extends JevResponseOptions> = z.infer<
  JevResponseSchema<T>
>;
