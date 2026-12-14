import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";
import { createLoginEntryService } from "./service.ts";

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

Deno.serve(createHandler(createLoginEntryService(client)));
