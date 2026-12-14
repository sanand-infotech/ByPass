import "server-only";

import { createSign } from "node:crypto";

const OWNER = "routedriveme-debug";
const REPOSITORY = "urbroute-backend";
const WORKFLOW = "run-database-query.yml";

export type ReadOnlyQuerySelection = {
  database: string;
  schema: string;
  table: string;
  columns: string[];
  limit: number;
};

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function requiredEnvironmentValue(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`The server-only ${name} setting is not configured.`);
  }
  return value;
}

function createAppJwt(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }),
  );
  const unsignedToken = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();

  return `${unsignedToken}.${signer.sign(privateKey).toString("base64url")}`;
}

function readInstallationToken(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "token" in payload &&
    typeof payload.token === "string"
  ) {
    return payload.token;
  }

  throw new Error("GitHub did not return an installation access token.");
}

async function getInstallationToken(): Promise<string> {
  const appId = requiredEnvironmentValue("GITHUB_APP_ID");
  const privateKey = requiredEnvironmentValue("GITHUB_APP_PRIVATE_KEY").replace(
    /\\n/g,
    "\n",
  );
  const installationId = requiredEnvironmentValue(
    "GITHUB_APP_INSTALLATION_ID",
  );
  const appJwt = createAppJwt(appId, privateKey);
  const response = await fetch(
    `https://api.github.com/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${appJwt}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: "{}",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `GitHub App installation-token request failed with HTTP ${response.status}. Check the App installation and repository permissions.`,
    );
  }

  return readInstallationToken(await response.json());
}

export async function dispatchReadOnlyQuery(
  selection: ReadOnlyQuerySelection,
): Promise<string> {
  const token = await getInstallationToken();
  const response = await fetch(
    `https://api.github.com/repos/${OWNER}/${REPOSITORY}/actions/workflows/${WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          environment: "production",
          database_name: selection.database,
          schema_name: selection.schema,
          table_name: selection.table,
          columns_json: JSON.stringify(selection.columns),
          row_limit: String(selection.limit),
        },
      }),
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `GitHub workflow dispatch failed with HTTP ${response.status}. Check that the App has Actions write permission and that the workflow exists on main.`,
    );
  }

  return `https://github.com/${OWNER}/${REPOSITORY}/actions/workflows/${WORKFLOW}`;
}
