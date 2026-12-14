import { parseFirebaseServiceAccount } from "./service_account.ts";

Deno.test("parses a Firebase service account from base64 JSON", () => {
  const json = JSON.stringify({
    project_id: "example-project",
    client_email: "service@example.test",
    private_key: "test-key",
  });
  const account = parseFirebaseServiceAccount(btoa(json));

  if (
    account.project_id !== "example-project" ||
    account.client_email !== "service@example.test" ||
    account.private_key !== "test-key"
  ) {
    throw new Error("Parsed Firebase service account fields did not match");
  }
});

Deno.test("rejects missing Firebase service account configuration", () => {
  let threw = false;
  try {
    parseFirebaseServiceAccount(undefined);
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error("Expected missing service account configuration to fail");
  }
});
