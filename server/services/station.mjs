// Read the authenticated parent directory. Never substitute the parent's own wallet.
export async function verifiedStation(config, request = fetch) {
  if (!config) return null;
  try {
    const response = await request("https://api.soxara.com/v1/api/sub-merchants", {
      headers: { Authorization: "Bearer " + config.key },
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const body = await response.json();
    const directory = body.data ?? body;
    const reject = reason => { console.warn("[services] directory " + reason); return null; };
    if (body.success === false || body.error) return reject("rejected");
    const lists = [Array.isArray(directory) ? directory : undefined, directory?.sub_merchants,
      directory?.subMerchants, body.data ? body.sub_merchants : undefined].filter(Array.isArray);
    if (lists.length !== 1 || directory?.has_more || body.has_more || directory?.next_cursor)
      return reject("unknown or incomplete response");
    const matches = lists[0].filter(s =>
      (s.merchant_name ?? s.merchantName ?? s.name)?.trim().toLowerCase() === "totag it services");
    if (matches.length !== 1) return reject(matches.length ? "ambiguous name" : "name not found");
    if (matches[0].active === false || matches[0].is_active === false) return reject("inactive");
    const id = matches[0].id ?? matches[0].sub_merchant_id;
    if (matches[0].sub_merchant_id && id !== matches[0].sub_merchant_id) return reject("conflicting IDs");
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) return reject("invalid ID");
    const pin = config.wallets["it-services"];
    if (pin && id !== pin) return reject("pin mismatch");
    if (Object.entries(config.wallets).some(([k,v]) => k !== "it-services" && v === id)) return reject("duplicate mapping");
    return { ...config, wallets: { ...config.wallets, "it-services": id } };
  } catch {
    return null;
  }
}
