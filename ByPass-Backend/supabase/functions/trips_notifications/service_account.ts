export interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export function parseFirebaseServiceAccount(
  encodedValue: string | undefined,
): FirebaseServiceAccount {
  if (!encodedValue) {
    throw new Error("FCM_SERVICE_ACCOUNT_JSON_BASE64 is required");
  }

  let value: unknown;
  try {
    const binary = atob(encodedValue.trim());
    const bytes = Uint8Array.from(
      binary,
      (character) => character.charCodeAt(0),
    );
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("FCM_SERVICE_ACCOUNT_JSON_BASE64 is not valid base64 JSON");
  }

  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Firebase service account must be a JSON object");
  }

  const account = value as Record<string, unknown>;
  if (
    typeof account.project_id !== "string" ||
    typeof account.client_email !== "string" ||
    typeof account.private_key !== "string"
  ) {
    throw new Error("Firebase service account is missing required fields");
  }

  return {
    project_id: account.project_id,
    client_email: account.client_email,
    private_key: account.private_key,
  };
}
