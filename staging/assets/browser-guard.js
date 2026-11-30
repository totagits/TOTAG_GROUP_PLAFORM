// CSP also prevents XMLHttpRequest, WebSocket, beacon and worker egress.
const originalFetch=window.fetch.bind(window);
window.fetch=(input,init)=>{const url=new URL(typeof input==='string'?input:input.url||String(input),location.origin);if(url.origin!==location.origin)return Promise.reject(new Error('External requests are disabled in Codex staging'));return originalFetch(input,init)};
document.addEventListener('click',e=>{const link=e.target.closest?.('a[href]');if(link&&new URL(link.href,location.origin).origin!==location.origin){e.preventDefault();window.alert('External navigation is disabled in Codex staging.')}},true);
for(const key of ['saas_token','saas_user','saas_tenant','catering_token','catering_user'])localStorage.removeItem(key);
