// CSP also prevents XMLHttpRequest, WebSocket, beacon and worker egress.
const originalFetch=window.fetch.bind(window);
window.fetch=(input,init)=>{const url=new URL(typeof input==='string'?input:input.url||String(input),location.origin);if(url.origin!==location.origin)return Promise.reject(new Error('External requests are disabled in Codex staging'));return originalFetch(input,init)};
document.addEventListener('click',e=>{const link=e.target.closest?.('a[href]');if(link&&new URL(link.href,location.origin).origin!==location.origin){e.preventDefault();window.alert('External navigation is disabled in Codex staging.')}},true);
for(const key of ['saas_token','saas_user','saas_tenant','catering_token','catering_user'])localStorage.removeItem(key);
// Legacy sign-in screens cannot authenticate Codex review accounts. Preserve the
// current host-only session and use the role-aware synthetic review workspace.
const legacyReviewLogins=new Set(['/admin-login','/farm/login','/catering/ops/login','/saas/login']);
const merchandiseRoutes=new Set(['/merchandise-account','/merchant-login','/order-tracking','/tgm-enterprise-login']);
const routeReviewLogin=()=>{const path=location.hash.startsWith('#/')?location.hash.slice(1).split('?')[0]:location.pathname;if(merchandiseRoutes.has(path))location.replace('/general-merchandise?review=orders');else if(legacyReviewLogins.has(path))location.replace('/staging')};
window.addEventListener('hashchange',routeReviewLogin);
window.addEventListener('popstate',routeReviewLogin);
routeReviewLogin();
