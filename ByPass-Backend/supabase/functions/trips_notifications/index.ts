import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";
import { createNotificationService } from "./service.ts";
import { parseFirebaseServiceAccount } from "./service_account.ts";

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const client = createClient(
  getRequiredEnv("SB_URL"),
  getRequiredEnv("SB_SERVICE_ROLE_KEY"),
);
const serviceAccount = parseFirebaseServiceAccount(
  Deno.env.get("FCM_SERVICE_ACCOUNT_JSON_BASE64"),
);

Deno.serve(createHandler(createNotificationService(client, serviceAccount)));
