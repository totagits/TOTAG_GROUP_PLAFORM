// Browser APIs use the current origin, including the independent staging host.
export function getApiBaseUrl(): string { return typeof window === 'undefined' ? '' : window.location.origin; }
export function getApiUrl(endpoint: string): string {
 const base=getApiBaseUrl();
 if(!base){if(/^https?:/i.test(endpoint))throw new Error('Browser origin required');return endpoint.startsWith('/')?endpoint:'/'+endpoint;}
 const url=new URL(endpoint.startsWith('/')||/^https?:/i.test(endpoint)?endpoint:'/'+endpoint,base);
 if(url.origin!==base)throw new Error('Cross-origin API requests are disabled');
 return url.href;
}
export const config={apiBaseUrl:getApiBaseUrl(),isDevelopment:import.meta.env.DEV,isProduction:import.meta.env.PROD};


// Staging's reverse proxy uses Authorization for browser Basic authentication.
export function cateringSessionHeaders(token: string): Record<string, string> {
 const header = import.meta.env.VITE_CATERING_STAGING === 'true'
   ? 'X-Catering-Authorization'
   : 'Authorization';
 return { [header]: 'Bearer ' + token };
}
