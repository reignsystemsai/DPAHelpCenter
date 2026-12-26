const encode = new TextEncoder();
const decode = new TextDecoder();

function base64(bytes) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(binary);
}
const fromBase64 = (value) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

export async function applicationKey(base64Key) {
  const bytes = fromBase64(base64Key);
  if (bytes.length !== 32) throw new Error("Invalid application encryption configuration");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptApplication(key, scope, payload) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encode.encode(scope) }, key, encode.encode(JSON.stringify(payload)),
  );
  return "v1:" + base64(iv) + ":" + base64(new Uint8Array(ciphertext));
}

export async function decryptApplication(key, scope, value) {
  const [version, iv, ciphertext] = value.split(":");
  if (version !== "v1") throw new Error("Unrecognized application envelope");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv), additionalData: encode.encode(scope) }, key, fromBase64(ciphertext),
  );
  return JSON.parse(decode.decode(plaintext));
}
