"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Database, ExternalLink, Loader2, Play, ShieldCheck } from "lucide-react";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader, PageShell } from "@/components/shared/page-header";

const databasesResponseSchema = z.object({
  databases: z.array(z.object({ name: z.string() })),
});

const tablesResponseSchema = z.object({
  tables: z.array(z.object({ schema: z.string(), name: z.string() })),
});

const columnsResponseSchema = z.object({
  columns: z.array(
    z.object({
      name: z.string(),
      dataType: z.string(),
      nullable: z.boolean(),
    }),
  ),
});

const dispatchResponseSchema = z.object({
  workflowUrl: z.string().url(),
  message: z.string(),
});

const errorResponseSchema = z.object({ error: z.string() });

type DatabaseOption = z.infer<
  typeof databasesResponseSchema
>["databases"][number];
type TableOption = z.infer<typeof tablesResponseSchema>["tables"][number];
type ColumnOption = z.infer<typeof columnsResponseSchema>["columns"][number];

async function requestJson<Schema extends z.ZodType>(
  url: string,
  schema: Schema,
  init?: RequestInit,
): Promise<z.infer<Schema>> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsedError = errorResponseSchema.safeParse(payload);
    throw new Error(
      parsedError.success
        ? parsedError.data.error
        : `Request failed with status ${response.status}.`,
    );
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("The server returned an unexpected response.");
  }
  return parsed.data;
}

function tableValue(table: TableOption): string {
  return JSON.stringify([table.schema, table.name]);
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function DatabaseQueryView() {
  const [databases, setDatabases] = useState<DatabaseOption[]>([]);
  const [database, setDatabase] = useState("");
  const [tables, setTables] = useState<TableOption[]>([]);
  const [selectedTableValue, setSelectedTableValue] = useState("");
  const [columns, setColumns] = useState<ColumnOption[]>([]);
  const [selectedColumnNames, setSelectedColumnNames] = useState<Set<string>>(
    new Set(),
  );
  const [rowLimit, setRowLimit] = useState("50");
  const [loadingDatabases, setLoadingDatabases] = useState(true);
  const [loadingTables, setLoadingTables] = useState(false);
  const [loadingColumns, setLoadingColumns] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<{
    workflowUrl: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    requestJson("/api/admin/database-query/databases", databasesResponseSchema)
      .then((result) => {
        if (active) setDatabases(result.databases);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load live database options.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingDatabases(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!database) return;

    let active = true;
    requestJson(
      `/api/admin/database-query/tables?database=${encodeURIComponent(database)}`,
      tablesResponseSchema,
    )
      .then((result) => {
        if (active) setTables(result.tables);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load live tables.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingTables(false);
      });

    return () => {
      active = false;
    };
  }, [database]);

  const selectedTable = tables.find(
    (table) => tableValue(table) === selectedTableValue,
  );

  useEffect(() => {
    if (!database || !selectedTable) return;

    let active = true;
    const parameters = new URLSearchParams({
      database,
      schema: selectedTable.schema,
      table: selectedTable.name,
    });

    requestJson(
      `/api/admin/database-query/columns?${parameters.toString()}`,
      columnsResponseSchema,
    )
      .then((result) => {
        if (!active) return;
        setColumns(result.columns);
        if (result.columns.length <= 100) {
          setSelectedColumnNames(
            new Set(result.columns.map((column) => column.name)),
          );
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load live columns.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingColumns(false);
      });

    return () => {
      active = false;
    };
  }, [database, selectedTable]);

  const selectedColumns = useMemo(
    () => columns.filter((column) => selectedColumnNames.has(column.name)),
    [columns, selectedColumnNames],
  );

  const queryPreview = useMemo(() => {
    if (!selectedTable || selectedColumns.length === 0) return "";
    return [
      `SELECT ${selectedColumns.map((column) => quoteIdentifier(column.name)).join(", ")}`,
      `FROM ${quoteIdentifier(selectedTable.schema)}.${quoteIdentifier(selectedTable.name)}`,
      `LIMIT ${rowLimit};`,
    ].join("\n");
  }, [rowLimit, selectedColumns, selectedTable]);

  function updateColumnSelection(name: string, checked: boolean) {
    setSelectedColumnNames((current) => {
      const next = new Set(current);
      if (checked) {
        if (next.size < 100) next.add(name);
      } else {
        next.delete(name);
      }
      return next;
    });
    setError(null);
    setDispatchResult(null);
  }

  async function requestApproval() {
    if (!database || !selectedTable || selectedColumns.length === 0) return;

    setSubmitting(true);
    setError(null);
    setDispatchResult(null);
    try {
      const result = await requestJson(
        "/api/admin/database-query/dispatch",
        dispatchResponseSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            database,
            schema: selectedTable.schema,
            table: selectedTable.name,
            columns: selectedColumns.map((column) => column.name),
            limit: Number(rowLimit),
          }),
        },
      );
      setDispatchResult(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start the GitHub Actions proposal.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        icon={Database}
        eyebrow="Admin"
        title="Run Database Query"
        description={<>Select from the live urbroute schema and review a bounded SELECT
            before requesting execution.</>}
        actions={<><Badge variant="outline" className="gap-1.5">
          <ShieldCheck className="size-3.5" />
          Read-only · Production
        </Badge></>}
      />

      {error ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/5 text-destructive flex items-start gap-3 rounded-xl border p-4 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Unable to continue</p>
            <p className="mt-1">{error}</p>
          </div>
        </div>
      ) : null}

      {dispatchResult ? (
        <div
          role="status"
          className="bg-primary/5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="text-primary mt-0.5 size-4 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Proposal workflow started</p>
              <p className="text-muted-foreground mt-1 text-sm">
                {dispatchResult.message}
              </p>
            </div>
          </div>
            <Button asChild size="sm" variant="outline">
              <a href={dispatchResult.workflowUrl} target="_blank" rel="noreferrer">
                Open GitHub Actions
                <ExternalLink className="size-4" />
              </a>
            </Button>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Database className="text-primary size-5" />
              Live data selection
            </CardTitle>
            <CardDescription>
              Options are loaded from the connected production database, not
              from a static list.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium" htmlFor="database-select">
                  Database
                </label>
                <Select
                  value={database}
                  onValueChange={(value) => {
                    setDatabase(value);
                    setLoadingTables(true);
                    setLoadingColumns(false);
                    setTables([]);
                    setSelectedTableValue("");
                    setColumns([]);
                    setSelectedColumnNames(new Set());
                    setError(null);
                    setDispatchResult(null);
                  }}
                  disabled={loadingDatabases || databases.length === 0}
                >
                  <SelectTrigger id="database-select" className="w-full">
                    <SelectValue
                      placeholder={
                        loadingDatabases ? "Loading databases…" : "Select database"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {databases.map((option) => (
                      <SelectItem key={option.name} value={option.name}>
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium" htmlFor="table-select">
                  Table
                </label>
                <Select
                  value={selectedTableValue}
                  onValueChange={(value) => {
                    setSelectedTableValue(value);
                    setLoadingColumns(Boolean(value));
                    setColumns([]);
                    setSelectedColumnNames(new Set());
                    setError(null);
                    setDispatchResult(null);
                  }}
                  disabled={!database || loadingTables || tables.length === 0}
                >
                  <SelectTrigger id="table-select" className="w-full">
                    <SelectValue
                      placeholder={
                        loadingTables
                          ? "Loading tables…"
                          : database
                            ? "Select table"
                            : "Select database first"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {tables.map((table) => (
                      <SelectItem key={tableValue(table)} value={tableValue(table)}>
                        {table.schema}.{table.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">Columns</p>
                  <p className="text-muted-foreground text-xs">
                    Choose up to 100 columns to include in the result.
                  </p>
                </div>
                {columns.length > 0 ? (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={columns.length > 100}
                      onClick={() =>
                        setSelectedColumnNames(
                          new Set(columns.map((column) => column.name)),
                        )
                      }
                    >
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedColumnNames(new Set())}
                    >
                      Clear
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="bg-muted/30 max-h-72 min-h-24 overflow-y-auto rounded-lg border p-2">
                {loadingColumns ? (
                  <div className="text-muted-foreground flex h-20 items-center justify-center gap-2 text-sm">
                    <Loader2 className="size-4 animate-spin" />
                    Loading live columns…
                  </div>
                ) : columns.length > 0 ? (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {columns.map((column) => {
                      const checked = selectedColumnNames.has(column.name);
                      const capped =
                        selectedColumnNames.size >= 100 && !checked;
                      return (
                        <label
                          key={column.name}
                          className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            className="accent-primary mt-0.5 size-4 shrink-0"
                            checked={checked}
                            disabled={capped}
                            onChange={(event) =>
                              updateColumnSelection(
                                column.name,
                                event.currentTarget.checked,
                              )
                            }
                          />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">
                              {column.name}
                            </span>
                            <span className="text-muted-foreground block truncate text-xs">
                              {column.dataType}
                              {column.nullable ? " · nullable" : ""}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-muted-foreground flex h-20 items-center justify-center px-4 text-center text-sm">
                    {selectedTable
                      ? "No columns were returned for this table."
                      : "Select a table to load its columns."}
                  </div>
                )}
              </div>
              <p className="text-muted-foreground text-xs">
                {selectedColumns.length} of {columns.length} columns selected
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Review operation</CardTitle>
            <CardDescription>
              The workflow validates this selection again before execution.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium" htmlFor="row-limit">
                Maximum rows
              </label>
              <Select value={rowLimit} onValueChange={setRowLimit}>
                <SelectTrigger id="row-limit" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 25, 50, 100].map((limit) => (
                    <SelectItem key={limit} value={String(limit)}>
                      {limit} rows
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Exact SELECT preview</p>
              <pre className="bg-muted min-h-28 overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-6">
                {queryPreview || "Choose a database, table, and columns."}
              </pre>
            </div>

            <div className="bg-muted/40 flex gap-3 rounded-lg border p-3">
              <ShieldCheck className="text-primary mt-0.5 size-4 shrink-0" />
              <p className="text-muted-foreground text-xs leading-5">
                Read-only SELECT only, capped at 100 rows. GitHub Actions
                displays the proposal first; execution waits for an authorized
                reviewer to approve it. Results are available to repository
                readers as a restricted Actions artifact.
              </p>
            </div>

            <Button
              type="button"
              onClick={requestApproval}
              disabled={
                submitting ||
                !database ||
                !selectedTable ||
                selectedColumns.length === 0
              }
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Play className="size-4" />
              )}
              {submitting ? "Starting proposal…" : "Request reviewer approval"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
