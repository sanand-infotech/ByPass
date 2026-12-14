import "server-only";

import postgres, { type TransactionSql } from "postgres";

export type DatabaseOption = {
  name: string;
};

export type TableOption = {
  schema: string;
  name: string;
};

export type ColumnOption = {
  name: string;
  dataType: string;
  nullable: boolean;
};

function getConnectionUrl(database?: string): string {
  const connectionString = process.env.URB_ROUTE_SUPABASE_DB_POOLER_URL;
  const projectId = process.env.URB_ROUTE_SUPABASE_PROJECT_ID;

  if (!connectionString || !projectId) {
    throw new Error(
      "The server-only database pooler URL and project ID are not configured.",
    );
  }

  const url = new URL(connectionString);
  const username = decodeURIComponent(url.username);

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname.endsWith(".pooler.supabase.com") ||
    !username.endsWith(`.${projectId}`)
  ) {
    throw new Error(
      "The configured database URL must be a Supabase pooler URL for the urbroute project.",
    );
  }

  if (database) {
    url.pathname = `/${encodeURIComponent(database)}`;
  }

  return url.toString();
}

async function withReadOnlyDatabase<T>(
  database: string | undefined,
  operation: (transaction: TransactionSql) => Promise<T>,
): Promise<T> {
  const client = postgres(getConnectionUrl(database), {
    max: 1,
    connect_timeout: 10,
    idle_timeout: 5,
    max_lifetime: 60,
    prepare: false,
    ssl: "require",
    connection: {
      application_name: "urbroute-portal-schema-browser",
      statement_timeout: 15_000,
      idle_in_transaction_session_timeout: 15_000,
    },
  });

  try {
    return await client.begin("read only", operation);
  } finally {
    await client.end({ timeout: 5 });
  }
}

export async function listDatabases(): Promise<DatabaseOption[]> {
  return withReadOnlyDatabase(undefined, async (transaction) => {
    const rows = await transaction`
      SELECT datname AS database_name
      FROM pg_catalog.pg_database
      WHERE datallowconn
        AND NOT datistemplate
        AND has_database_privilege(current_user, oid, 'CONNECT')
      ORDER BY datname
    `;

    return rows.map((row) => ({ name: String(row.database_name) }));
  });
}

async function assertDatabaseAvailable(database: string): Promise<void> {
  const availableDatabases = await listDatabases();

  if (!availableDatabases.some((option) => option.name === database)) {
    throw new Error("The selected database is unavailable to this connection.");
  }
}

export async function listTables(database: string): Promise<TableOption[]> {
  await assertDatabaseAvailable(database);

  return withReadOnlyDatabase(database, async (transaction) => {
    const rows = await transaction`
      SELECT table_schema AS schema_name, table_name
      FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
        AND table_schema NOT IN ('pg_catalog', 'information_schema')
        AND table_schema NOT LIKE 'pg_toast%'
      ORDER BY table_schema, table_name
    `;

    return rows.map((row) => ({
      schema: String(row.schema_name),
      name: String(row.table_name),
    }));
  });
}

export async function listColumns(
  database: string,
  schema: string,
  table: string,
): Promise<ColumnOption[]> {
  await assertDatabaseAvailable(database);

  return withReadOnlyDatabase(database, async (transaction) => {
    const rows = await transaction`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = ${schema}
        AND table_name = ${table}
      ORDER BY ordinal_position
    `;

    return rows.map((row) => ({
      name: String(row.column_name),
      dataType: String(row.data_type),
      nullable: row.is_nullable === "YES",
    }));
  });
}
