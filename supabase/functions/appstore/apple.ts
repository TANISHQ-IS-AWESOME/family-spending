// Checks data signed by the App Store (StoreKit 2 transactions and App Store Server Notifications V2).
// Each one is a JWS whose x5c header carries Apple's certificate chain: a signing certificate, Apple's
// intermediate (Worldwide Developer Relations) and Apple Root CA - G3. We pin the root and check every
// link, the Apple-specific markers on the intermediate and the signing certificate, and the signature.
import * as x509 from "npm:@peculiar/x509@1.12.3";

x509.cryptoProvider.set(crypto);

// Apple Root CA - G3, SHA-256 fingerprint 63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79
export const APPLE_ROOT_G3 =
  "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==";
const OID_INTERMEDIATE = "1.2.840.113635.100.6.2.1";
const OID_SIGNING = "1.2.840.113635.100.6.11.1";

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (s: string) => b64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const text = (u: Uint8Array) => new TextDecoder().decode(u);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export class AppleSignatureError extends Error {}

const ROOT_SHA256 = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";
let rootChecked = false;
async function checkPinnedRoot(rootB64: string) {
  if (rootB64 !== APPLE_ROOT_G3 || rootChecked) return;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b64(rootB64)));
  if ([...d].map((x) => x.toString(16).padStart(2, "0")).join("") !== ROOT_SHA256) throw new AppleSignatureError("pinned_root_corrupt");
  rootChecked = true;
}

/** Checks leaf -> intermediate -> pinned root at the given time and returns the signing certificate. */
export async function verifyAppleChain(x5c: string[], at: Date, rootB64 = APPLE_ROOT_G3) {
  if (!Array.isArray(x5c) || x5c.length !== 3) throw new AppleSignatureError("chain_length");
  await checkPinnedRoot(rootB64);
  const [leaf, mid, root] = x5c.map((c) => new x509.X509Certificate(b64(c)));
  if (!same(new Uint8Array(root.rawData), b64(rootB64))) throw new AppleSignatureError("untrusted_root");
  if (!mid.getExtension(OID_INTERMEDIATE)) throw new AppleSignatureError("intermediate_oid");
  if (!leaf.getExtension(OID_SIGNING)) throw new AppleSignatureError("signing_oid");
  if (!(await mid.verify({ publicKey: root.publicKey, date: at }))) throw new AppleSignatureError("intermediate_signature");
  if (!(await leaf.verify({ publicKey: mid.publicKey, date: at }))) throw new AppleSignatureError("signing_signature");
  return leaf;
}

/** Verifies a JWS signed by the App Store and returns its decoded payload. */
export async function verifyAppleJws<T = Record<string, unknown>>(jws: string, rootB64 = APPLE_ROOT_G3): Promise<T> {
  const parts = String(jws || "").split(".");
  if (parts.length !== 3) throw new AppleSignatureError("malformed");
  const [h, p, s] = parts;
  let header: { alg?: string; x5c?: string[] }, payload: T & { signedDate?: number };
  try {
    header = JSON.parse(text(b64url(h)));
    payload = JSON.parse(text(b64url(p)));
  } catch {
    throw new AppleSignatureError("malformed");
  }
  if (header.alg !== "ES256") throw new AppleSignatureError("algorithm");
  // Apple checks the chain as of the moment it signed; fall back to now
  const at = typeof payload.signedDate === "number" ? new Date(payload.signedDate) : new Date();
  const leaf = await verifyAppleChain(header.x5c || [], at, rootB64);
  const key = await leaf.publicKey.export({ name: "ECDSA", namedCurve: "P-256" }, ["verify"]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64url(s), new TextEncoder().encode(h + "." + p));
  if (!ok) throw new AppleSignatureError("signature");
  return payload;
}
