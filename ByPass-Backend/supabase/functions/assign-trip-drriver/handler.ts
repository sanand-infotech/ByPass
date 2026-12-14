import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { assignTripDriver } from "./service.ts";

interface AssignTripInput {
  driverId: number;
  tripId: number;
}

export function parseAssignTripInput(value: unknown): AssignTripInput {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Request body must be an object");
  }

  const { driverId, tripId } = value as Record<string, unknown>;
  if (
    typeof driverId !== "number" ||
    !Number.isSafeInteger(driverId) ||
    driverId <= 0
  ) {
    throw new Error("driverId must be a positive safe integer");
  }
  if (
    typeof tripId !== "number" ||
    !Number.isSafeInteger(tripId) ||
    tripId <= 0
  ) {
    throw new Error("tripId must be a positive safe integer");
  }

  return { driverId, tripId };
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createHandler(client: SupabaseClient) {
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
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    let input: AssignTripInput;
    try {
      input = parseAssignTripInput(await request.json());
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    try {
      await assignTripDriver(client, input);
      return jsonResponse({ message: "driver assigned successfully" }, 200);
    } catch (error) {
      console.error("Could not assign driver to trip", error);
      return jsonResponse({ error: "Could not assign driver to trip" }, 500);
    }
  };
}
