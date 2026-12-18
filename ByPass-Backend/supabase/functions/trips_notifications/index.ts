import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";
import { createNotificationService } from "./service.ts";
import { parseFirebaseServiceAccount } from "./service_account.ts";

// SB_* can be set explicitly; otherwise the SUPABASE_* values that Supabase injects into
// every deployed function are used, so the service role key need not be copied into a secret.
function getRequiredEnv(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name);
    if (value) return value;
  }
  throw new Error(`Missing required environment variable: ${names.join(" or ")}`);
}

const client = createClient(
  getRequiredEnv("SB_URL", "SUPABASE_URL"),
  getRequiredEnv("SB_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
);
const serviceAccount = parseFirebaseServiceAccount(
  Deno.env.get("FCM_SERVICE_ACCOUNT_JSON_BASE64"),
);

Deno.serve(createHandler(createNotificationService(client, serviceAccount)));
