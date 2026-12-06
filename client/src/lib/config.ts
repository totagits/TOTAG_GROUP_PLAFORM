// Environment configuration for API endpoints
export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host.includes("github.io") || host === "totaggroup.com" || host.includes("totaggroup") || host === "totag.network" || host.includes("totag")) {
      return "https://srv1902704.hstgr.cloud";
    }
  }
  return import.meta.env.VITE_API_BASE_URL || "https://srv1902704.hstgr.cloud";
}

export function getApiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
    return endpoint;
  }
  if (typeof window !== "undefined" &&
      ["totaggroup.com", "www.totaggroup.com"].includes(window.location.hostname) &&
      /^\/api\/(?:catering|kitchen)(?:[/?]|$)/.test(cleanEndpoint)) {
    return cleanEndpoint;
  }
  const base = getApiBaseUrl();
  return `${base}${cleanEndpoint}`;
}

export const config = {
  apiBaseUrl: getApiBaseUrl(),
  isDevelopment: import.meta.env.DEV,
  isProduction: import.meta.env.PROD,
};

export function cateringSessionHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}
