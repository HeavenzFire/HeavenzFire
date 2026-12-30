const KEY_NAME = "hf_local_receipt_hmac_key";
async function getKey() {
  let stored = await chrome.storage.local.get(KEY_NAME);
  if (!stored[KEY_NAME]) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const encoded = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    await chrome.storage.local.set({ [KEY_NAME]: encoded });
    stored = { [KEY_NAME]: encoded };
  }
  const raw = Uint8Array.from(stored[KEY_NAME].match(/.{2}/g), x => parseInt(x, 16));
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
export async function sealReceipt(kind, payload) {
  const body = { schema: "heavenzfire.spirit-avatar.receipt.v1", kind, createdAt: new Date().toISOString(), payload };
  const canonical = JSON.stringify(body);
  const key = await getKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(canonical));
  const signature = Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
  const receipt = { ...body, signature: { algorithm: "HMAC-SHA256", scope: "this-Chrome-installation-only", value: signature, externalAttestation: false } };
  const all = await chrome.storage.local.get(["hf_receipts"]);
  const receipts = Array.isArray(all.hf_receipts) ? all.hf_receipts : [];
  receipts.push(receipt);
  await chrome.storage.local.set({ hf_receipts: receipts.slice(-200) });
  return receipt;
}
