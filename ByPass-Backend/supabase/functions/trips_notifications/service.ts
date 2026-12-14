import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { JWT } from "npm:google-auth-library@9";
import type { FirebaseServiceAccount } from "./service_account.ts";

export interface NotificationPayload {
  userId?: number;
  userType?: string;
  orgId?: number;
  title: string;
  message: string;
  tripId: number;
}

export interface NotificationService {
  notifyUser(payload: NotificationPayload): Promise<unknown>;
  notifyGroup(payload: NotificationPayload): Promise<void>;
}

export function createNotificationService(
  client: SupabaseClient,
  serviceAccount: FirebaseServiceAccount,
): NotificationService {
  async function getAccessToken(): Promise<string> {
    const jwtClient = new JWT({
      email: serviceAccount.client_email,
      key: serviceAccount.private_key,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });

    return await new Promise((resolve, reject) => {
      jwtClient.authorize((error, tokens) => {
        if (error) {
          reject(error);
          return;
        }
        if (!tokens?.access_token) {
          reject(new Error("Firebase did not return an access token"));
          return;
        }
        resolve(tokens.access_token);
      });
    });
  }

  async function sendNotification(
    payload: NotificationPayload,
    fcmToken: string,
    accessToken: string,
  ): Promise<unknown> {
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: {
            token: fcmToken,
            notification: {
              title: payload.title,
              body: payload.message,
            },
            data: {
              tripId: payload.tripId.toString(),
            },
          },
        }),
      },
    );

    const result = await response.json();
    if (!response.ok) {
      throw new Error(`Firebase Messaging returned ${response.status}`);
    }
    return result;
  }

  // Keeps a copy in the in-app inbox (public.notifications) so a missed push is not lost. Best effort: the push
  // goes out even when the table is not created yet (42P01 / PGRST205) or the row cannot be saved.
  async function saveInbox(
    payload: NotificationPayload,
    recipients: Array<{ id: number; org_id: number | null }>,
  ): Promise<void> {
    const rows = recipients
      .filter((user) => typeof user.org_id === "number")
      .map((user) => ({
        org_id: user.org_id,
        user_id: user.id,
        trip_id: payload.tripId > 0 ? payload.tripId : null,
        title: payload.title,
        message: payload.message,
      }));
    if (rows.length === 0) {
      return;
    }
    const { error } = await client.from("notifications").insert(rows);
    if (error && error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("Could not save notifications to the inbox", error);
    }
  }

  return {
    async notifyUser(payload) {
      const { data, error } = await client.from("users")
        .select("id, org_id, fcmToken")
        .eq("id", payload.userId).single();
      if (error) {
        throw error;
      }
      await saveInbox(payload, [{ id: data.id, org_id: data.org_id }]);
      if (typeof data?.fcmToken !== "string" || !data.fcmToken) {
        // Nothing to push to, but the inbox row above still reaches the user.
        return { pushed: false, reason: "no_fcm_token" };
      }

      return await sendNotification(
        payload,
        data.fcmToken,
        await getAccessToken(),
      );
    },

    async notifyGroup(payload) {
      const { data, error } = await client.from("users")
        .select("id, org_id, fcmToken")
        .eq("user_type", payload.userType)
        .eq("org_id", payload.orgId);
      if (error) {
        throw error;
      }
      await saveInbox(payload, data ?? []);

      const accessToken = await getAccessToken();
      for (const user of data ?? []) {
        if (typeof user.fcmToken !== "string" || !user.fcmToken) {
          continue;
        }
        try {
          await sendNotification(payload, user.fcmToken, accessToken);
        } catch (error) {
          console.error("Could not send group notification", error);
        }
      }
    },
  };
}
