import { NextResponse } from "next/server";
import { z } from "zod";

import {
  isSameOriginRequest,
  logDatabaseQueryError,
  requireDatabaseQueryAdmin,
} from "@/lib/database-query/access";
import { dispatchReadOnlyQuery } from "@/lib/database-query/github-app";
import { listColumns, listTables } from "@/lib/database-query/read-only-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const selectionSchema = z.object({
  database: z.string().min(1).max(63),
  schema: z.string().min(1).max(63),
  table: z.string().min(1).max(63),
  columns: z
    .array(z.string().min(1).max(63))
    .min(1)
    .max(100)
    .refine((columns) => new Set(columns).size === columns.length),
  limit: z.number().int().min(1).max(100),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "This request must come from the portal." },
      { status: 403 },
    );
  }

  const access = await requireDatabaseQueryAdmin();
  if (access.response) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "The query selection must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = selectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Choose a live database, table, at least one column, and a row limit between 1 and 100.",
      },
      { status: 400 },
    );
  }

  const selection = parsed.data;
  let columns: Awaited<ReturnType<typeof listColumns>>;

  try {
    const tables = await listTables(selection.database);
    if (
      !tables.some(
        (option) =>
          option.schema === selection.schema &&
          option.name === selection.table,
      )
    ) {
      return NextResponse.json(
        {
          error:
            "The selected table is no longer available. Refresh the table list and review the query.",
        },
        { status: 409 },
      );
    }

    columns = await listColumns(
      selection.database,
      selection.schema,
      selection.table,
    );
  } catch (error) {
    logDatabaseQueryError("selection revalidation failed", error);
    return NextResponse.json(
      {
        error:
          "Could not revalidate the live selection. Verify the urbroute database connection and try again.",
      },
      { status: 503 },
    );
  }

  const availableColumns = new Set(columns.map((column) => column.name));
  if (selection.columns.some((column) => !availableColumns.has(column))) {
    return NextResponse.json(
      {
        error:
          "One or more selected columns are no longer available. Refresh the column list and review the query.",
      },
      { status: 409 },
    );
  }

  try {
    const workflowUrl = await dispatchReadOnlyQuery(selection);
    return NextResponse.json(
      {
        workflowUrl,
        message:
          "The proposal workflow has started. Execution waits for authorized GitHub Environment approval.",
      },
      {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    logDatabaseQueryError("workflow dispatch failed", error);
    return NextResponse.json(
      {
        error:
          "Could not start the GitHub Actions proposal. Verify the GitHub App installation and server-side credentials.",
      },
      { status: 502 },
    );
  }
}
