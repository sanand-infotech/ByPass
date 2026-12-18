import { JWT } from "npm:google-auth-library@9";
import type { FirebaseServiceAccount } from "../trips_notifications/service_account.ts";
import type { PushSender, QueuedPush, SendResult } from "./handler.ts";

/** FCM HTTP v1. The access token is cached until shortly before it expires. */
export function createFcmSender(account: FirebaseServiceAccount, fetchImpl: typeof fetch = fetch): PushSender {
  let cached: { token: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.until > Date.now()) return cached.token;
    const jwt = new JWT({
      email: account.client_email,
      key: account.private_key,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });
    const { access_token, expiry_date } = await jwt.authorize();
    if (!access_token) throw new Error("Firebase did not return an access token");
    cached = { token: access_token, until: (expiry_date ?? Date.now() + 3_000_000) - 60_000 };
    return access_token;
  }

  return {
    async send(token: string, platform: string, push: QueuedPush): Promise<SendResult> {
      const data: Record<string, string> = {};
      for (const [k, v] of Object.entries(push.data ?? {})) data[k] = String(v);
      const offer = data.type === "offer";
      const response = await fetchImpl(
        `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await accessToken()}` },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: push.title, body: push.body },
              data,
              android: {
                priority: "high",
                // An offer is useless once it has expired (20 seconds by default).
                ttl: offer ? "20s" : "600s",
                notification: { channel_id: offer ? "mobility_offers" : "mobility_trips" },
              },
              apns: {
                headers: { "apns-priority": "10", ...(offer ? { "apns-expiration": String(Math.floor(Date.now() / 1000) + 20) } : {}) },
                payload: { aps: { sound: "default" } },
              },
            },
          }),
        },
      );
      if (response.ok) {
        await response.body?.cancel();
        return { ok: true };
      }
      const text = await response.text();
      // UNREGISTERED / INVALID_ARGUMENT on the token: the app was removed or the token is wrong.
      const dead = response.status === 404 || (response.status === 400 && /registration token|UNREGISTERED/i.test(text));
      return { ok: false, dead, error: `fcm_${response.status}` };
    },
  };
}
