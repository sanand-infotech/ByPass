import { NextResponse } from "next/server";

import {
  logDatabaseQueryError,
  requireDatabaseQueryAdmin,
} from "@/lib/database-query/access";
import { listTables } from "@/lib/database-query/read-only-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = await requireDatabaseQueryAdmin();
  if (access.response) return access.response;

  const database = new URL(request.url).searchParams.get("database");
  if (!database) {
    return NextResponse.json(
      { error: "Select a database to list its tables." },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(
      { tables: await listTables(database) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logDatabaseQueryError("table discovery failed", error);
    return NextResponse.json(
      {
        error:
          "Could not retrieve live tables for that database. Verify database access and the pooler connection.",
      },
      { status: 503 },
    );
  }
}
