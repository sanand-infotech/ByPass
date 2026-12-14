import { NextResponse } from "next/server";

import {
  logDatabaseQueryError,
  requireDatabaseQueryAdmin,
} from "@/lib/database-query/access";
import { listDatabases } from "@/lib/database-query/read-only-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const access = await requireDatabaseQueryAdmin();
  if (access.response) return access.response;

  try {
    return NextResponse.json(
      { databases: await listDatabases() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logDatabaseQueryError("database discovery failed", error);
    return NextResponse.json(
      {
        error:
          "Could not retrieve live database options. Check the server-only urbroute pooler configuration and database connectivity.",
      },
      { status: 503 },
    );
  }
}
