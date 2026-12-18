import { assertEquals } from "jsr:@std/assert@1";
import { createHandler, deliver, type PushSender, type PushStore, type QueuedPush, sameSecret } from "./handler.ts";

function push(id: number, tokens: string[]): QueuedPush {
  return { id, account_id: "a", title: "New ride request", body: "₹132", data: { type: "offer", request_id: 1 }, tokens, platforms: tokens.map(() => "android") };
}

function fakeStore(items: QueuedPush[]) {
  const finished: { sent: number[]; failed: Record<string, string>; dead: string[] }[] = [];
  const store: PushStore = {
    claim: () => Promise.resolve(items),
    finish: (sent, failed, dead) => {
      finished.push({ sent, failed, dead });
      return Promise.resolve();
    },
  };
  return { store, finished };
}

const sender: PushSender = {
  send: (token) =>
    Promise.resolve(
      token === "gone" ? { ok: false, dead: true, error: "fcm_404" } : token === "flaky" ? { ok: false, dead: false, error: "fcm_503" } : { ok: true },
    ),
};

Deno.test("sends to every device and reports dead tokens", async () => {
  const { store, finished } = fakeStore([push(1, ["good", "gone"]), push(2, ["flaky"]), push(3, [])]);
  const result = await deliver(store, sender);
  assertEquals(result, { claimed: 3, sent: 1, failed: 2, deadTokens: 1 });
  assertEquals(finished[0].sent, [1]);
  assertEquals(finished[0].failed, { "2": "fcm_503", "3": "no_device" });
  assertEquals(finished[0].dead, ["gone"]);
});

Deno.test("a sender that throws is recorded, not fatal", async () => {
  const { store, finished } = fakeStore([push(1, ["good"]), push(2, ["good"])])
  let calls = 0
  const throwing: PushSender = { send: () => (++calls === 1 ? Promise.reject(new Error("bad key")) : Promise.resolve({ ok: true })) }
  const result = await deliver(store, throwing)
  assertEquals(result.sent, 1)
  assertEquals(finished[0].failed, { "1": "send_failed: bad key" })
})

Deno.test("nothing queued: nothing reported", async () => {
  const { store, finished } = fakeStore([]);
  assertEquals((await deliver(store, sender)).claimed, 0);
  assertEquals(finished.length, 0);
});

Deno.test("refuses calls without the right secret", async () => {
  const { store } = fakeStore([push(1, ["good"])]);
  const handler = createHandler("s3cret-value", store, sender);
  assertEquals((await handler(new Request("http://x", { method: "POST" }))).status, 401);
  assertEquals((await handler(new Request("http://x", { method: "POST", headers: { "x-push-secret": "wrong" } }))).status, 401);
  assertEquals((await handler(new Request("http://x", { method: "GET", headers: { "x-push-secret": "s3cret-value" } }))).status, 405);
  const ok = await handler(new Request("http://x", { method: "POST", headers: { "x-push-secret": "s3cret-value" } }));
  assertEquals(ok.status, 200);
  assertEquals((await ok.json()).sent, 1);
});

Deno.test("refuses everything when no secret is configured", async () => {
  const { store } = fakeStore([]);
  const handler = createHandler(undefined, store, sender);
  assertEquals((await handler(new Request("http://x", { method: "POST", headers: { "x-push-secret": "" } }))).status, 401);
});

Deno.test("secret comparison", () => {
  assertEquals(sameSecret("abc", "abc"), true);
  assertEquals(sameSecret("abc", "abd"), false);
  assertEquals(sameSecret("abc", "abcd"), false);
});
