/** Maximum agent turn text length accepted before structured-output parsing. */
export const DEFAULT_MAX_STRUCTURED_RESPONSE_LENGTH = 1_048_576;

const FENCE_OPEN_PATTERN = /^```([\w-]*)$/;

export function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function normalizeFenceLanguage(language: string | undefined): string {
  return (language ?? "").toLowerCase();
}

function isAllowedFenceLanguage(language: string): boolean {
  return language === "" || language === "json";
}

function readLineBounds(
  text: string,
  start: number,
): { line: string; nextIndex: number } {
  let end = start;
  while (end < text.length && text[end] !== "\n" && text[end] !== "\r") {
    end += 1;
  }

  let nextIndex = end;
  if (text[nextIndex] === "\r") {
    nextIndex += 1;
  }
  if (text[nextIndex] === "\n") {
    nextIndex += 1;
  }

  return { line: text.slice(start, end), nextIndex };
}

/** Line-oriented fence scan; avoids regex backtracking on huge unclosed fences. */
export function scanFenceContents(rawText: string): string[] {
  const contents: string[] = [];
  let index = 0;

  while (index < rawText.length) {
    const openLine = readLineBounds(rawText, index);
    index = openLine.nextIndex;
    const openMatch = FENCE_OPEN_PATTERN.exec(openLine.line.trim());
    if (openMatch === null) {
      continue;
    }

    const language = normalizeFenceLanguage(openMatch[1]);
    const bodyStart = index;
    let bodyEnd = rawText.length;

    while (index < rawText.length) {
      const closeLine = readLineBounds(rawText, index);
      if (/^```\s*$/.test(closeLine.line.trim())) {
        bodyEnd = index;
        index = closeLine.nextIndex;
        break;
      }
      index = closeLine.nextIndex;
    }

    if (!isAllowedFenceLanguage(language)) {
      continue;
    }

    const content = rawText.slice(bodyStart, bodyEnd).trim();
    if (content) {
      contents.push(content);
    }
  }

  return contents;
}

export function extractFirstFenceCandidate(
  rawText: string,
): string | undefined {
  return scanFenceContents(rawText)[0];
}

function findBalancedJsonEnd(
  text: string,
  start: number,
  open: "{" | "[",
  close: "}" | "]",
): number {
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (character === "\\") {
        escape = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
      continue;
    }

    if (character === open) {
      depth += 1;
    } else if (character === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

/** Collects parseable object/array substrings in left-to-right order. */
export function scanBareJsonSubstrings(text: string): string[] {
  const results: string[] = [];
  let index = 0;

  while (index < text.length) {
    const character = text[index];
    if (character !== "{" && character !== "[") {
      index += 1;
      continue;
    }

    const open = character as "{" | "[";
    const close = open === "{" ? "}" : "]";
    const end = findBalancedJsonEnd(text, index, open, close);
    if (end === -1) {
      index += 1;
      continue;
    }

    const candidate = text.slice(index, end + 1);
    if (tryParseJson(candidate) !== null) {
      results.push(candidate);
    }
    index = end + 1;
  }

  return results;
}

export function sliceJsonObject(text: string): string | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    return undefined;
  }

  return text.slice(start, end + 1);
}

export function sliceJsonArray(text: string): string | undefined {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");

  if (start === -1 || end === -1 || end <= start) {
    return undefined;
  }

  return text.slice(start, end + 1);
}

function appendUniqueCandidate(
  candidates: string[],
  seen: Set<string>,
  candidate: string | undefined,
): void {
  if (!candidate || seen.has(candidate)) {
    return;
  }

  seen.add(candidate);
  candidates.push(candidate);
}

/** Collects JSON extraction candidates in architecture-defined priority order. */
export function collectJsonCandidates(rawText: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const hasJsonDelimiters = rawText.includes("{") || rawText.includes("[");

  for (const fence of scanFenceContents(rawText)) {
    appendUniqueCandidate(candidates, seen, fence);
  }

  if (!hasJsonDelimiters) {
    return candidates;
  }

  for (const bare of scanBareJsonSubstrings(rawText)) {
    appendUniqueCandidate(candidates, seen, bare);
  }

  const trimmed = rawText.trim();
  appendUniqueCandidate(candidates, seen, trimmed);
  appendUniqueCandidate(candidates, seen, sliceJsonObject(trimmed));
  appendUniqueCandidate(candidates, seen, sliceJsonArray(trimmed));

  return candidates;
}

export function parseJsonFromCandidates(candidates: string[]): unknown | null {
  let lastParsed: unknown | null = null;
  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate);
    if (parsed !== null) {
      lastParsed = parsed;
    }
  }

  return lastParsed;
}

export function parseJsonFromResponse(rawText: string): unknown | null {
  return parseJsonFromCandidates(collectJsonCandidates(rawText));
}
