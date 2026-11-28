import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { AppleSignatureError, verifyAppleJws } from "./apple.ts";

// Tilly Pro bought inside the iPhone and iPad app (App Store in-app purchase). verify_jwt is off:
//  - { action: "verify", jws, restore? }  The app sends the StoreKit 2 transaction it just received.
//    Needs the signed-in user's token in the Authorization header.
//  - { signedPayload }  App Store Server Notifications V2: renewals, cancellations, refunds, billing problems.
//    In App Store Connect > App Information > App Store Server Notifications, set the Production and Sandbox
//    URLs (Version 2) to this function's URL.
// Everything Apple sends is signed; anything that doesn't check out against Apple's root certificate is refused.

const BUNDLE_ID = Deno.env.get("APPLE_BUNDLE_ID") || "io.github.tanishqisawesome.tilly";
const PLANS: Record<string, "month" | "year"> = { tilly_pro_monthly: "month", tilly_pro_yearly: "year" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Tx = {
  transactionId: string; originalTransactionId: string; bundleId: string; productId: string;
  expiresDate?: number; revocationDate?: number; appAccountToken?: string; environment?: string;
};
type Renewal = { autoRenewStatus?: number; gracePeriodExpiresDate?: number };
type Notice = {
  notificationType: string; subtype?: string; notificationUUID?: string;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string; signedRenewalInfo?: string; status?: number };
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE = ["trialing", "active", "past_due"];

async function signedIn(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data?.user ? null : data.user;
}

async function log(kind: string, uid: string | null, ref: string | null, detail: unknown) {
  await admin.from("sp_store_events").insert({ source: "apple", kind, user_id: uid, ref, detail });
}

// Apple's subscription status codes: 1 active, 2 expired, 3 billing retry, 4 grace period, 5 revoked
async function save(uid: string, tx: Tx, renewal: Renewal | null, statusCode?: number) {
  const now = Date.now();
  let status: string, end: number;
  if (tx.revocationDate) { status = "canceled"; end = tx.revocationDate; }
  else if (statusCode === 4 && renewal?.gracePeriodExpiresDate) { status = "past_due"; end = renewal.gracePeriodExpiresDate; }
  else if (statusCode === 3) { status = "past_due"; end = tx.expiresDate ?? now; }
  else if (statusCode === 2 || statusCode === 5) { status = "canceled"; end = Math.min(tx.expiresDate ?? now, now); }
  else { end = tx.expiresDate ?? now; status = end > now ? "active" : "canceled"; }

  const { data: cur, error } = await admin.from("sp_entitlements")
    .select("status, source, current_period_end, apple_original_transaction_id").eq("user_id", uid).maybeSingle();
  if (error) throw error;
  if (cur) {
    const curLive = LIVE.includes(cur.status) && (!cur.current_period_end || new Date(cur.current_period_end).getTime() > now);
    // lifetime Pro is never swapped for a subscription
    if (curLive && !cur.current_period_end) return "kept_lifetime";
    // an ended App Store subscription doesn't cancel a card plan, a code or a different App Store subscription
    if (status === "canceled" && curLive && cur.source !== "apple") return "kept_other";
    if (cur.source === "apple" && cur.apple_original_transaction_id && cur.apple_original_transaction_id !== tx.originalTransactionId && status === "canceled") return "kept_other";
  }
  const row = {
    user_id: uid,
    status,
    source: "apple",
    plan: PLANS[tx.productId] || "month",
    current_period_end: new Date(end).toISOString(),
    cancel_at_period_end: renewal ? renewal.autoRenewStatus === 0 : false,
    apple_original_transaction_id: tx.originalTransactionId,
    apple_environment: tx.environment || null,
    store_product_id: tx.productId,
    updated_at: new Date().toISOString(),
  };
  const up = await admin.from("sp_entitlements").upsert(row, { onConflict: "user_id" });
  if (up.error) throw up.error;
  // referral months: banked while the plan renews, started once it stops
  await admin.rpc("sp_settle_bonus", { p_uid: uid });
  return status;
}

// Which Tilly account owns this App Store subscription, if any
async function holderOf(originalTransactionId: string) {
  const { data } = await admin.from("sp_entitlements").select("user_id").eq("apple_original_transaction_id", originalTransactionId).maybeSingle();
  return (data?.user_id as string) || null;
}

async function release(uid: string) {
  // the subscription moved to another Tilly account (restored there)
  const r = await admin.from("sp_entitlements").update({
    apple_original_transaction_id: null, updated_at: new Date().toISOString(),
  }).eq("user_id", uid);
  if (r.error) throw r.error;
  await admin.from("sp_entitlements").update({ status: "canceled", current_period_end: new Date().toISOString() })
    .eq("user_id", uid).eq("source", "apple");
}

async function onVerify(req: Request, body: { jws?: string; restore?: boolean }) {
  const user = await signedIn(req);
  if (!user) return json({ error: "not_signed_in" }, 401);
  const tx = await verifyAppleJws<Tx>(String(body.jws || ""));
  if (tx.bundleId !== BUNDLE_ID || !PLANS[tx.productId]) return json({ error: "wrong_product" }, 400);
  const token = (tx.appAccountToken || "").toLowerCase();
  const holder = await holderOf(tx.originalTransactionId);
  const mine = (!token || token === user.id.toLowerCase()) && (!holder || holder === user.id);
  if (!mine) {
    // bought while signed in to a different Tilly account: only an explicit restore moves it here
    if (!body.restore) return json({ error: "other_account" }, 409);
    if (holder && holder !== user.id) await release(holder);
  }
  const status = await save(user.id, tx, null);
  await log(body.restore ? "restore" : "verify", user.id, tx.originalTransactionId, { productId: tx.productId, environment: tx.environment, status });
  const { data: ent } = await admin.from("sp_entitlements").select("*").eq("user_id", user.id).maybeSingle();
  return json({ ok: true, status, entitlement: ent });
}

async function onNotice(body: { signedPayload?: string }) {
  const note = await verifyAppleJws<Notice>(String(body.signedPayload || ""));
  if (note.notificationType === "TEST") { await log("TEST", null, null, { env: note.data?.environment }); return json({ ok: true }); }
  if (note.data?.bundleId && note.data.bundleId !== BUNDLE_ID) return json({ ok: true, ignored: "bundle" });
  const tx = note.data?.signedTransactionInfo ? await verifyAppleJws<Tx>(note.data.signedTransactionInfo) : null;
  const renewal = note.data?.signedRenewalInfo ? await verifyAppleJws<Renewal>(note.data.signedRenewalInfo) : null;
  if (!tx || !PLANS[tx.productId]) return json({ ok: true, ignored: "no_transaction" });
  // the account that holds it wins (a restore may have moved it); otherwise the account that bought it
  let uid = await holderOf(tx.originalTransactionId);
  if (!uid && tx.appAccountToken && UUID.test(tx.appAccountToken)) uid = tx.appAccountToken.toLowerCase();
  if (!uid) {
    await log("no_account", null, tx.originalTransactionId, { type: note.notificationType, subtype: note.subtype });
    return json({ ok: true, ignored: "no_account" });
  }
  let status = "";
  try {
    status = await save(uid, tx, renewal, note.data?.status);
  } catch (e) {
    // the account was deleted: nothing to update
    if (String((e as { code?: string }).code) === "23503") { await log("deleted_account", uid, tx.originalTransactionId, {}); return json({ ok: true }); }
    throw e;
  }
  await log(note.notificationType, uid, tx.originalTransactionId, { subtype: note.subtype, status, apple: note.data?.status, id: note.notificationUUID });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.signedPayload) return await onNotice(body);
    if (body.action === "verify") return await onVerify(req, body);
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    if (e instanceof AppleSignatureError) return json({ error: "bad_signature", detail: e.message }, 400);
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
});
