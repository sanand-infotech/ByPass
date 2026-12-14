import { corsHeaders } from "../_shared/cors.ts";
import type { LoginEntry, LoginEntryService } from "./service.ts";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createHandler(service: LoginEntryService) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse("Method not allowed", 405);
    }

    let body: Record<string, unknown>;
    try {
      const value: unknown = await request.json();
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Request body must be an object");
      }
      body = value as Record<string, unknown>;
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    const entry: LoginEntry = {
      userId: body.userId,
      orgId: body.orgId,
      latLon: body.latLon,
      ipAddress: request.headers.get("x-forwarded-for"),
    };

    try {
      return jsonResponse(await service(entry), 200);
    } catch (error) {
      console.error("Could not save login entry", error);
      return jsonResponse({ error: "Could not save login entry" }, 500);
    }
  };
}
