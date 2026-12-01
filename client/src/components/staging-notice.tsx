import { useLayoutEffect, type RefObject } from "react";

export const isCodexReview = () => typeof document !== "undefined" && document.documentElement.dataset.codexStaging === "true";

export function useStagingHeaderLayout(ref: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    if (!isCodexReview() || !ref.current) return;
    document.querySelector("[data-codex-fallback-notice]")?.remove();
    const update = () => document.documentElement.style.setProperty("--codex-header-height", `${ref.current?.getBoundingClientRect().height ?? 0}px`);
    const observer = new ResizeObserver(update);
    observer.observe(ref.current);
    update();
    return () => observer.disconnect();
  }, [ref]);
}

export default function StagingNotice() {
  if (!isCodexReview()) return null;
  return <aside className="codex-staging-notice" data-codex-notice role="note" aria-label="Codex staging notice">
    <span>Codex staging: synthetic review only. Enterprise modules and external integrations remain disabled.</span>
    <a href="/staging">Review workspace</a>
  </aside>;
}
