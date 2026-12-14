import { Twilio } from "https://deno.land/x/twilio@0.1.1/Twilio.ts";

export interface SmsConfiguration {
  accountSid: string;
  authToken: string;
  messagingServiceSid: string;
  phoneNumber: string;
}

export type SmsService = (phone: string) => Promise<unknown>;

export function createSmsService(config: SmsConfiguration): SmsService {
  const client = new Twilio(
    config.accountSid,
    config.authToken,
    config.messagingServiceSid,
    `+${config.phoneNumber}`,
  );

  return async (phone) => {
    return await client.sendMessage(phone, "helllo im twillio tester");
  };
}
