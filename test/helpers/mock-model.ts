import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** One tool call the mock model asks for before its final answer. */
export type MockToolCall = {
  name: string;
  namespace?: string;
  input: Record<string, unknown>;
};

export type MockModel = {
  url: string;
  /** Bodies of every model request, as JSON text. */
  requests: string[];
  close: () => Promise<void>;
};

type SseEvent = { type: string } & Record<string, unknown>;

function sendSse(res: ServerResponse, events: SseEvent[]): void {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  res.end();
}

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function respondAsOpenAi(
  res: ServerResponse,
  body: string,
  calls: MockToolCall[],
  finalText: string,
): void {
  const index = countMatches(body, /"type":"function_call_output"/g);
  const call = calls[index];
  const item = call
    ? {
        type: "function_call",
        id: `item-${index}`,
        call_id: `call-${index}`,
        name: call.name,
        ...(call.namespace && { namespace: call.namespace }),
        arguments: JSON.stringify(call.input),
      }
    : {
        type: "message",
        role: "assistant",
        id: `item-${index}`,
        content: [{ type: "output_text", text: finalText }],
      };

  sendSse(res, [
    { type: "response.created", response: { id: "response" } },
    { type: "response.output_item.done", output_index: 0, item },
    {
      type: "response.completed",
      response: {
        id: "response",
        usage: {
          input_tokens: 1,
          input_tokens_details: null,
          output_tokens: 1,
          output_tokens_details: null,
          total_tokens: 2,
        },
      },
    },
  ]);
}

function respondAsAnthropic(
  res: ServerResponse,
  body: string,
  calls: MockToolCall[],
  finalText: string,
): void {
  const request = JSON.parse(body) as { model: string; stream?: boolean };
  const isAgentTurn = body.includes('"name":"Bash"');
  const index = countMatches(body, /"type":"tool_result"/g);
  const call = isAgentTurn ? calls[index] : undefined;
  const message = {
    id: "message",
    type: "message",
    role: "assistant",
    model: request.model,
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };

  if (!request.stream) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ...message,
        content: [{ type: "text", text: finalText }],
        stop_reason: "end_turn",
      }),
    );
    return;
  }

  sendSse(res, [
    { type: "message_start", message: { ...message, content: [] } },
    {
      type: "content_block_start",
      index: 0,
      content_block: call
        ? { type: "tool_use", id: `toolu_${index}`, name: call.name, input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: call
        ? { type: "input_json_delta", partial_json: JSON.stringify(call.input) }
        : { type: "text_delta", text: finalText },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: {
        stop_reason: call ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: { output_tokens: 1 },
    },
    { type: "message_stop" },
  ]);
}

/** Serves the OpenAI Responses and Anthropic Messages APIs on localhost. */
export async function startMockModel(
  calls: MockToolCall[],
  finalText: string,
): Promise<MockModel> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0];
      if (req.method === "POST" && path.endsWith("/responses")) {
        requests.push(body);
        respondAsOpenAi(res, body, calls, finalText);
      } else if (req.method === "POST" && path.endsWith("/v1/messages")) {
        requests.push(body);
        respondAsAnthropic(res, body, calls, finalText);
      } else {
        res.writeHead(404, { "content-type": "application/json" });
        res.end("{}");
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
