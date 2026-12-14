import { createGeocodingHandler } from "./geocoding.ts";

Deno.test("geocoder rejects requests without an address", async () => {
  const handler = createGeocodingHandler();
  const response = await handler(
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

Deno.test("geocoder rejects unsupported methods", async () => {
  const handler = createGeocodingHandler();
  const response = await handler(
    new Request("https://example.test", { method: "GET" }),
  );

  if (response.status !== 405) {
    throw new Error(`Expected 405, got ${response.status}`);
  }
});
