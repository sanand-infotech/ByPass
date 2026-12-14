import { corsHeaders } from "../_shared/cors.ts";
import type { SmsService } from "./service.ts";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createHandler(sendSms: SmsService) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse("Method not allowed", 405);
    }

    let phone: string;
    try {
      const body: unknown = await request.json();
      if (
        body === null ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        !("phone" in body) ||
        typeof body.phone !== "string" ||
        !body.phone.trim()
      ) {
        throw new Error("phone is required");
      }
      phone = body.phone.trim();
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    try {
      return jsonResponse(await sendSms(phone), 200);
    } catch (error) {
      console.error("Could not send SMS", error);
      return jsonResponse({ error: "Could not send SMS" }, 502);
    }
  };
}
