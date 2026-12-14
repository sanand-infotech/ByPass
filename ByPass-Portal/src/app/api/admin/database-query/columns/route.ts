import { NextResponse } from "next/server";

import {
  logDatabaseQueryError,
  requireDatabaseQueryAdmin,
} from "@/lib/database-query/access";
import { listColumns } from "@/lib/database-query/read-only-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = await requireDatabaseQueryAdmin();
  if (access.response) return access.response;

  const parameters = new URL(request.url).searchParams;
  const database = parameters.get("database");
  const schema = parameters.get("schema");
  const table = parameters.get("table");

  if (!database || !schema || !table) {
    return NextResponse.json(
      { error: "Select a database and table to list its columns." },
      { status: 400 },
    );
  }

  try {
    const columns = await listColumns(database, schema, table);
    if (columns.length === 0) {
      return NextResponse.json(
        { error: "The selected table does not exist or has no visible columns." },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { columns },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logDatabaseQueryError("column discovery failed", error);
    return NextResponse.json(
      {
        error:
          "Could not retrieve live columns for that table. Verify database access and the pooler connection.",
      },
      { status: 503 },
    );
  }
}
