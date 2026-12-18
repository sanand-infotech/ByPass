import { createClient } from "npm:@supabase/supabase-js@2";
import { parseFirebaseServiceAccount } from "../trips_notifications/service_account.ts";
import { createFcmSender } from "./fcm.ts";
import { createHandler, type PushStore, type QueuedPush } from "./handler.ts";

function env(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name);
    if (value) return value;
  }
  throw new Error(`Missing required environment variable: ${names.join(" or ")}`);
}

const db = createClient(env("SB_URL", "SUPABASE_URL"), env("SB_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
  db: { schema: "mobility" },
});

const store: PushStore = {
  async claim(limit) {
    const { data, error } = await db.rpc("claim_pushes", { p_limit: limit });
    if (error) throw new Error(`claim_pushes: ${error.message}`);
    return (data ?? []) as QueuedPush[];
  },
  async finish(sent, failed, deadTokens) {
    const { error } = await db.rpc("finish_pushes", { p_sent: sent, p_failed: failed, p_dead_tokens: deadTokens });
    if (error) throw new Error(`finish_pushes: ${error.message}`);
  },
};

const sender = createFcmSender(parseFirebaseServiceAccount(Deno.env.get("FCM_SERVICE_ACCOUNT_JSON_BASE64")));

Deno.serve(createHandler(Deno.env.get("MOBILITY_PUSH_SECRET"), store, sender));
