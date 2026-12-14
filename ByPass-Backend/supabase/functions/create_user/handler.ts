import { corsHeaders } from "../_shared/cors.ts";
import type { CreateUserRequest, CreateUserService } from "./service.ts";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("User data must be an object");
  }
  return value as Record<string, unknown>;
}

export function createHandler(createUser: CreateUserService) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse("Method not allowed", 405);
    }

    let payload: CreateUserRequest;
    try {
      const body: unknown = await request.json();
      const requestBody = asRecord(body);
      payload = {
        userData: asRecord(requestBody.userData),
        driversTable: requestBody.driversTable === undefined
          ? undefined
          : asRecord(requestBody.driversTable),
        passengersTable: requestBody.passengersTable === undefined
          ? undefined
          : asRecord(requestBody.passengersTable),
        desktopTable: requestBody.desktopTable === undefined
          ? undefined
          : asRecord(requestBody.desktopTable),
      };
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Invalid request",
      }, 400);
    }

    try {
      return jsonResponse(await createUser(payload), 200);
    } catch (error) {
      console.error("Error creating user", error);
      return jsonResponse({
        error: error instanceof Error ? error.message : "User creation failed",
      }, 400);
    }
  };
}
