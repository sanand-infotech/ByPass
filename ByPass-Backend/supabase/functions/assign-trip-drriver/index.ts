import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";

const supabaseUrl = Deno.env.get("SB_URL");
const serviceRoleKey = Deno.env.get("SB_SERVICE_ROLE_KEY");

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("SB_URL and SB_SERVICE_ROLE_KEY are required");
}

Deno.serve(createHandler(createClient(supabaseUrl, serviceRoleKey)));
