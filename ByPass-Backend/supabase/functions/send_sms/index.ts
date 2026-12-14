import { createHandler } from "./handler.ts";
import { createSmsService } from "./service.ts";

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

Deno.serve(createHandler(createSmsService({
  accountSid: getRequiredEnv("TWILIO_ACCOUNT_SID"),
  authToken: getRequiredEnv("TWILIO_AUTH_TOKEN"),
  messagingServiceSid: getRequiredEnv("TWILLIO_SID"),
  phoneNumber: getRequiredEnv("TWILLIO_PHONE"),
})));
