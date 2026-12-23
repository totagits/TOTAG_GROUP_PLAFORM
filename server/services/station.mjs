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
    const directory = body.success === true ? body.data : body;
    if (body.success === false || !Array.isArray(directory?.sub_merchants)) return null;
    const matches = directory.sub_merchants.filter(s =>
      s.merchant_name?.trim().toLowerCase() === "totag it services");
    if (matches.length !== 1) return null;
    const id = matches[0].id;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) return null;
    const pin = config.wallets["it-services"];
    if (pin && id !== pin) return null;
    if (Object.entries(config.wallets).some(([k,v]) => k !== "it-services" && v === id)) return null;
    return { ...config, wallets: { ...config.wallets, "it-services": id } };
  } catch {
    return null;
  }
}
