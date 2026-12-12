const bytes = new TextEncoder();
const contactPattern = /^[0-9]{1,30}$/;
const noncePattern = /^[a-f0-9]{32}$/;
const purposes = new Set(["assessment", "registration"]);
const lifetime = 24 * 60 * 60;

async function signingKey(secret, usage) {
  return crypto.subtle.importKey("raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function issueDotAttribution({ contact, purpose, secret, now = Date.now() }) {
  if (!contactPattern.test(contact) || !purposes.has(purpose) || !secret || secret.length < 32) return null;
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const expires = Math.floor(now / 1000) + lifetime;
  const payload = [contact, purpose, expires, nonce].join(".");
  const signature = await crypto.subtle.sign("HMAC", await signingKey(secret, "sign"), bytes.encode(payload));
  return payload + "." + hex(signature);
}

export async function verifyDotAttribution({ token, purpose, secret, now = Date.now() }) {
  if (typeof token !== "string" || token.length > 160 || !purposes.has(purpose) || !secret || secret.length < 32) return null;
  const parts = token.split(".");
  const [contact, kind, expires, nonce, signature] = parts;
  if (parts.length !== 5 || !contactPattern.test(contact) || kind !== purpose ||
    !/^\d{10}$/.test(expires) || !noncePattern.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const current = Math.floor(now / 1000);
  if (+expires < current || +expires > current + lifetime) return null;
  const digest = Uint8Array.from(signature.match(/../g), (byte) => parseInt(byte, 16));
  const valid = await crypto.subtle.verify("HMAC", await signingKey(secret, "verify"), digest, bytes.encode(parts.slice(0,4).join(".")));
  return valid ? { contact, nonce } : null;
}
