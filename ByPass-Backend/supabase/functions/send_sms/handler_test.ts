import { createHandler } from "./handler.ts";

Deno.test("SMS handler rejects unsupported methods", async () => {
  const response = await createHandler(() => Promise.resolve({}))(
    new Request("https://example.test", { method: "GET" }),
  );

  if (response.status !== 405) {
    throw new Error(`Expected 405, got ${response.status}`);
  }
});

Deno.test("SMS handler rejects a missing phone number", async () => {
  const response = await createHandler(() => Promise.resolve({}))(
    new Request("https://example.test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
  );

  if (response.status !== 400) {
    throw new Error(`Expected 400, got ${response.status}`);
  }
});
