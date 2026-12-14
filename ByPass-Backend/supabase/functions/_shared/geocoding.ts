import { corsHeaders } from "./cors.ts";

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parseAddress(value: unknown): string {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !("address" in value) ||
    typeof value.address !== "string" ||
    !value.address.trim()
  ) {
    throw new Error("address is required");
  }
  return value.address.trim();
}

async function getLocation(address: string): Promise<unknown> {
  const endpoint = new URL(getRequiredEnv("GEOCODE_API_ENDPOINT"));
  endpoint.searchParams.set("q", address);
  endpoint.searchParams.set("api_key", getRequiredEnv("GEOCODE_API_KEY"));

  const response = await fetch(endpoint);
  if (!response.ok) {
    throw new Error(`Geocoding provider returned ${response.status}`);
  }
  return await response.json();
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createGeocodingHandler() {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", {
        headers: {
          ...corsHeaders,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
      });
    }

    if (request.method !== "POST") {
      return jsonResponse("Method not allowed", 405);
    }

    let address: string;
    try {
      address = parseAddress(await request.json());
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    try {
      return jsonResponse(await getLocation(address), 200);
    } catch (error) {
      console.error("Geocoding request failed", error);
      return jsonResponse({ error: "Unable to resolve address" }, 502);
    }
  };
}
