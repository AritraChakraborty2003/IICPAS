"use client";

/**
 * Renders an HTML string ONCE and leaves it alone until the string itself changes.
 *
 * Why: React 19 re-applies `dangerouslySetInnerHTML` on every re-render of the
 * parent (it compares the {__html} object, not the text). The Digital Hub
 * re-renders on timers (batch clock, heartbeat, progress), so topic pages were
 * rebuilt every 30 s: animations restarted, embedded frames/simulations reloaded
 * and images were downloaded again. With this component the content stays still
 * until the student opens a different topic or refreshes the browser.
 */
import { forwardRef, memo, useMemo, type CSSProperties } from "react";

type StableHtmlProps = {
  html?: string | null;
  className?: string;
  style?: CSSProperties;
};

const StableHtmlInner = forwardRef<HTMLDivElement, StableHtmlProps>(function StableHtml(
  { html, className, style },
  ref,
) {
  const inner = useMemo(() => ({ __html: html || "" }), [html]);
  return <div ref={ref} className={className} style={style} dangerouslySetInnerHTML={inner} />;
});

const StableHtml = memo(
  StableHtmlInner,
  (a, b) => a.html === b.html && a.className === b.className && a.style === b.style,
);

export default StableHtml;
