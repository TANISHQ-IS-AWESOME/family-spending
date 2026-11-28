import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Tilly Pro bought inside the Android app from Google Play (Play Billing). verify_jwt is off:
//  - { action: "verify", token, restore? }  The app sends the purchase token it just received (signed-in user).
//  - { message: { data } }  Real-time developer notifications pushed by Google Cloud Pub/Sub. We never trust
//    what a notification says: we only take the purchase token from it and ask Google for the real state.
// Stays off until these secrets are set in Supabase (Edge Functions > Secrets):
//   GOOGLE_PLAY_SERVICE_ACCOUNT  the JSON key of a service account with access to the app in Play Console
//   GOOGLE_PLAY_PACKAGE          optional, defaults to the app id below

const PACKAGE = Deno.env.get("GOOGLE_PLAY_PACKAGE") || "io.github.tanishqisawesome.tilly";
const PRODUCT = "tilly_pro";
const PLANS: Record<string, "month" | "year"> = { monthly: "month", yearly: "year" };
const ACCOUNT = (() => {
  try { return JSON.parse(Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT") || "null"); } catch { return null; }
})() as { client_email: string; private_key: string; token_uri?: string } | null;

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
const LIVE = ["trialing", "active", "past_due"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signedIn(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data?.user ? null : data.user;
}
const log = (kind: string, uid: string | null, ref: string | null, detail: unknown) =>
  admin.from("sp_store_events").insert({ source: "google", kind, user_id: uid, ref: ref ? ref.slice(0, 24) : null, detail });

// ---- Google API access with the service account ----
const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  return btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
let cached: { token: string; until: number } | null = null;
async function accessToken() {
  if (cached && cached.until > Date.now() + 60e3) return cached.token;
  const pem = ACCOUNT!.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const aud = ACCOUNT!.token_uri || "https://oauth2.googleapis.com/token";
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    b64url(JSON.stringify({ iss: ACCOUNT!.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud, iat, exp: iat + 3600 }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const res = await fetch(aud, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(sig) }),
  });
  const out = await res.json();
  if (!res.ok || !out.access_token) throw new Error("google_auth_failed: " + (out.error || res.status));
  cached = { token: out.access_token, until: Date.now() + (out.expires_in || 3600) * 1000 };
  return cached.token;
}

type Sub = {
  subscriptionState?: string;
  linkedPurchaseToken?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: { productId?: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean }; offerDetails?: { basePlanId?: string } }[];
};
async function lookup(purchaseToken: string): Promise<Sub | null> {
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(PACKAGE)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetch(url, { headers: { Authorization: "Bearer " + await accessToken() } });
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new Error("google_lookup_failed: " + res.status);
  return await res.json();
}

async function holderOf(token: string) {
  const { data } = await admin.from("sp_entitlements").select("user_id").eq("google_purchase_token", token).maybeSingle();
  return (data?.user_id as string) || null;
}

async function save(uid: string, token: string, sub: Sub) {
  const item = (sub.lineItems || []).find((l) => l.productId === PRODUCT) || sub.lineItems?.[0];
  if (!item || item.productId !== PRODUCT) return "wrong_product";
  const now = Date.now();
  const expiry = item.expiryTime ? Date.parse(item.expiryTime) : now;
  const state = sub.subscriptionState || "";
  let status = "canceled";
  if (state === "SUBSCRIPTION_STATE_ACTIVE" || state === "SUBSCRIPTION_STATE_CANCELED") status = expiry > now ? "active" : "canceled";
  else if (state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD") status = "past_due";
  const { data: cur } = await admin.from("sp_entitlements").select("status, source, current_period_end, google_purchase_token").eq("user_id", uid).maybeSingle();
  if (cur) {
    const curLive = LIVE.includes(cur.status) && (!cur.current_period_end || new Date(cur.current_period_end).getTime() > now);
    if (curLive && !cur.current_period_end) return "kept_lifetime";
    if (status === "canceled" && curLive && (cur.source !== "google" || cur.google_purchase_token !== token)) return "kept_other";
  }
  const up = await admin.from("sp_entitlements").upsert({
    user_id: uid,
    status,
    source: "google",
    plan: PLANS[item.offerDetails?.basePlanId || ""] || "month",
    current_period_end: new Date(status === "canceled" ? Math.min(expiry, now) : expiry).toISOString(),
    cancel_at_period_end: !(item.autoRenewingPlan?.autoRenewEnabled ?? false),
    google_purchase_token: token,
    store_product_id: PRODUCT + ":" + (item.offerDetails?.basePlanId || ""),
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (up.error) throw up.error;
  await admin.rpc("sp_settle_bonus", { p_uid: uid });
  return status;
}

async function onVerify(req: Request, body: { token?: string; restore?: boolean }) {
  const user = await signedIn(req);
  if (!user) return json({ error: "not_signed_in" }, 401);
  const token = String(body.token || "");
  if (!token || token.length > 1000) return json({ error: "bad_request" }, 400);
  const sub = await lookup(token);
  if (!sub) return json({ error: "not_found" }, 404);
  const owner = (sub.externalAccountIdentifiers?.obfuscatedExternalAccountId || "").toLowerCase();
  const holder = await holderOf(token);
  const mine = (!owner || owner === user.id.toLowerCase()) && (!holder || holder === user.id);
  if (!mine) {
    if (!body.restore) return json({ error: "other_account" }, 409);
    if (holder && holder !== user.id) {
      await admin.from("sp_entitlements").update({ google_purchase_token: null, updated_at: new Date().toISOString() }).eq("user_id", holder);
      await admin.from("sp_entitlements").update({ status: "canceled", current_period_end: new Date().toISOString() }).eq("user_id", holder).eq("source", "google");
    }
  }
  // an upgrade or resubscribe replaces an older token: drop the old one
  if (sub.linkedPurchaseToken) {
    await admin.from("sp_entitlements").update({ google_purchase_token: null }).eq("google_purchase_token", sub.linkedPurchaseToken).neq("user_id", user.id);
  }
  const status = await save(user.id, token, sub);
  await log(body.restore ? "restore" : "verify", user.id, token, { state: sub.subscriptionState, status });
  const { data: ent } = await admin.from("sp_entitlements").select("*").eq("user_id", user.id).maybeSingle();
  return json({ ok: status !== "wrong_product", status, entitlement: ent });
}

async function onPush(body: { message?: { data?: string } }) {
  let msg: { packageName?: string; subscriptionNotification?: { purchaseToken?: string; notificationType?: number }; testNotification?: unknown };
  try { msg = JSON.parse(atob(body.message?.data || "")); } catch { return json({ ok: true, ignored: "bad_message" }); }
  if (msg.testNotification) { await log("TEST", null, null, {}); return json({ ok: true }); }
  const token = msg.subscriptionNotification?.purchaseToken;
  if (!token || (msg.packageName && msg.packageName !== PACKAGE)) return json({ ok: true, ignored: "no_token" });
  const sub = await lookup(token);
  if (!sub) return json({ ok: true, ignored: "unknown_token" });
  let uid = await holderOf(token);
  const owner = sub.externalAccountIdentifiers?.obfuscatedExternalAccountId || "";
  if (!uid && UUID.test(owner)) uid = owner.toLowerCase();
  if (!uid) { await log("no_account", null, token, { type: msg.subscriptionNotification?.notificationType }); return json({ ok: true }); }
  try {
    const status = await save(uid, token, sub);
    await log("notice_" + msg.subscriptionNotification?.notificationType, uid, token, { state: sub.subscriptionState, status });
  } catch (e) {
    if (String((e as { code?: string }).code) === "23503") return json({ ok: true });
    throw e;
  }
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);
  const body = await req.json().catch(() => ({}));
  if (body.action === "config") return json({ payments: !!ACCOUNT });
  if (!ACCOUNT) return json({ error: "play_off" }, 503);
  try {
    if (body.message) return await onPush(body);
    if (body.action === "verify") return await onVerify(req, body);
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
});
