import { createHandler } from "./handler.ts";

Deno.test("login-entry handler reports persistence failures", async () => {
  const response = await createHandler(() =>
    Promise.reject(new Error("database unavailable"))
  )(
    new Request("https://example.test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: 1, orgId: 1, latLon: "0,0" }),
    }),
  );

  if (response.status !== 500) {
    throw new Error(`Expected 500, got ${response.status}`);
  }
});
