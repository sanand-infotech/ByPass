// Sends queued mobility push notifications (mobility.push_outbox) by Firebase Cloud Messaging.
// Called by pg_cron through pg_net when something is queued (mobility.push_kick), with a shared secret.

export interface QueuedPush {
  id: number;
  account_id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  tokens: string[];
  platforms: string[];
}

export interface PushStore {
  claim(limit: number): Promise<QueuedPush[]>;
  finish(sent: number[], failed: Record<string, string>, deadTokens: string[]): Promise<void>;
}

export type SendResult = { ok: true } | { ok: false; dead: boolean; error: string };

export interface PushSender {
  send(token: string, platform: string, push: QueuedPush): Promise<SendResult>;
}

/** Constant-time comparison, so the secret can't be guessed byte by byte from response times. */
export function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** One run: claim, send to every device of each account, report. Returns counts for the log. */
export async function deliver(store: PushStore, sender: PushSender, limit = 100) {
  const pushes = await store.claim(limit);
  const sent: number[] = [];
  const failed: Record<string, string> = {};
  const dead: string[] = [];
  for (const push of pushes) {
    if (!push.tokens.length) {
      failed[String(push.id)] = "no_device";
      continue;
    }
    let delivered = false;
    const errors: string[] = [];
    for (let i = 0; i < push.tokens.length; i++) {
      let result: SendResult;
      try {
        result = await sender.send(push.tokens[i], push.platforms[i] ?? "android", push);
      } catch (error) {
        // Credentials or network: record it on this message and carry on with the others.
        result = { ok: false, dead: false, error: `send_failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200) };
      }
      if (result.ok) delivered = true;
      else {
        errors.push(result.error);
        if (result.dead) dead.push(push.tokens[i]);
      }
    }
    if (delivered) sent.push(push.id);
    else failed[String(push.id)] = errors.join("; ").slice(0, 300) || "failed";
  }
  if (pushes.length) await store.finish(sent, failed, dead);
  return { claimed: pushes.length, sent: sent.length, failed: Object.keys(failed).length, deadTokens: dead.length };
}

export function createHandler(secret: string | undefined, store: PushStore, sender: PushSender) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!secret || !sameSecret(req.headers.get("x-push-secret") ?? "", secret)) {
      return new Response("Unauthorized", { status: 401 });
    }
    try {
      const result = await deliver(store, sender);
      return Response.json({ ok: true, ...result });
    } catch (error) {
      console.error("mobility-push failed", error instanceof Error ? error.message : error);
      return Response.json({ ok: false }, { status: 500 });
    }
  };
}
