import { NextResponse } from "next/server";

import { getCurrentUserResult } from "@/lib/auth/current-user";

export async function requireDatabaseQueryAdmin(): Promise<{
  response?: NextResponse;
}> {
  const result = await getCurrentUserResult();

  if (result.status !== "ok") {
    return {
      response: NextResponse.json(
        { error: "Sign in to access database query tools." },
        { status: 401 },
      ),
    };
  }

  if (!result.user.isOrgAdmin) {
    return {
      response: NextResponse.json(
        { error: "Organization administrator access is required." },
        { status: 403 },
      ),
    };
  }

  return {};
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function logDatabaseQueryError(
  operation: string,
  error: unknown,
): void {
  const message = error instanceof Error ? error.message : "Unknown error";
  const connectionString = process.env.URB_ROUTE_SUPABASE_DB_POOLER_URL;
  const safeMessage = connectionString
    ? message.replaceAll(connectionString, "[REDACTED]")
    : message;

  console.error(`[database-query] ${operation}: ${safeMessage}`);
}
