import { prettifyError } from "zod";
import type { z } from "zod";

import {
  DEFAULT_MAX_STRUCTURED_RESPONSE_LENGTH,
  collectJsonCandidates,
  tryParseJson,
} from "./extract-json.js";

export type StructuredParseResult<T> =
  { ok: true; data: T } | { ok: false; failure: string };

const AMBIGUOUS_ANSWER_FAILURE =
  "Response contained more than one distinct valid JSON answer.";

function structuredOutputLengthFailure(maxLength: number): string {
  return `Response exceeded the ${maxLength} character structured-output limit.`;
}

export function parseStructuredResponse<T>(
  rawText: string,
  responseSchema: z.ZodType<T>,
  options?: { maxLength?: number },
): StructuredParseResult<T> {
  const maxLength =
    options?.maxLength ?? DEFAULT_MAX_STRUCTURED_RESPONSE_LENGTH;
  if (rawText.length > maxLength) {
    return {
      ok: false,
      failure: structuredOutputLengthFailure(maxLength),
    };
  }

  const candidates = collectJsonCandidates(rawText);
  let lastValid: T | undefined;
  let lastValidFingerprint: string | undefined;
  let lastSchemaFailure: string | undefined;
  let ambiguous = false;

  for (const candidate of candidates) {
    const json = tryParseJson(candidate);
    if (json === null) {
      continue;
    }

    const result = responseSchema.safeParse(json);
    if (!result.success) {
      lastSchemaFailure = prettifyError(result.error);
      continue;
    }

    const fingerprint = JSON.stringify(result.data);
    if (
      lastValidFingerprint !== undefined &&
      fingerprint !== lastValidFingerprint
    ) {
      ambiguous = true;
    }

    lastValidFingerprint = fingerprint;
    lastValid = result.data;
  }

  if (ambiguous) {
    return {
      ok: false,
      failure: AMBIGUOUS_ANSWER_FAILURE,
    };
  }

  if (lastValid === undefined) {
    return {
      ok: false,
      failure: lastSchemaFailure ?? "Response did not contain valid JSON.",
    };
  }

  return {
    ok: true,
    data: lastValid,
  };
}
