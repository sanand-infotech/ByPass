import { corsHeaders } from "../_shared/cors.ts";
import type { NotificationPayload, NotificationService } from "./service.ts";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parsePayload(value: unknown): NotificationPayload {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Request body must be an object");
  }

  const payload = value as Record<string, unknown>;
  if (
    typeof payload.title !== "string" ||
    typeof payload.message !== "string" ||
    typeof payload.tripId !== "number" ||
    !Number.isSafeInteger(payload.tripId)
  ) {
    throw new Error("title, message, and an integer tripId are required");
  }

  if (typeof payload.userId === "number" && payload.userId > 0) {
    return {
      userId: payload.userId,
      title: payload.title,
      message: payload.message,
      tripId: payload.tripId,
    };
  }

  if (
    typeof payload.userType !== "string" ||
    typeof payload.orgId !== "number" ||
    !Number.isSafeInteger(payload.orgId)
  ) {
    throw new Error(
      "userType and integer orgId are required for group notifications",
    );
  }

  return {
    userType: payload.userType,
    orgId: payload.orgId,
    title: payload.title,
    message: payload.message,
    tripId: payload.tripId,
  };
}

export function createHandler(service: NotificationService) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse("Method not allowed", 405);
    }

    let payload: NotificationPayload;
    try {
      payload = parsePayload(await request.json());
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    try {
      if (payload.userId && payload.userId > 0) {
        return jsonResponse(await service.notifyUser(payload), 200);
      }
      await service.notifyGroup(payload);
      return jsonResponse("Okay", 200);
    } catch (error) {
      console.error("Notification request failed", error);
      return jsonResponse({ error: "Unable to send notification" }, 500);
    }
  };
}
