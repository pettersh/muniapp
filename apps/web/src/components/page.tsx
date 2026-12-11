import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";

let firstPageShown = false;

/** For tests: treat the next page as the first one after loading. */
export function resetPageFocus(): void {
  firstPageShown = false;
}

/**
 * A page: its `h1`, and the document title. On every route change after the first page, focus
 * moves to the `h1`, so screen readers announce the new page (research R15, FR-035).
 */
export function Page({
  title,
  heading,
  children,
  className,
  style,
  before,
}: {
  /** The document title, before " – Muni". */
  title: string;
  /** The `h1`; defaults to the title. */
  heading?: ReactNode;
  children?: ReactNode;
  /** Added to the page's class, such as `page-list`. */
  className?: string;
  style?: CSSProperties;
  /** Shown above the `h1`, such as a link back. */
  before?: ReactNode;
}) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const location = useLocation();

  useEffect(() => {
    document.title = `${title} – ${t("app.name")}`;
  }, [title, t]);

  useEffect(() => {
    if (firstPageShown) headingRef.current?.focus();
    firstPageShown = true;
  }, [location.key]);

  return (
    <main className={className ? `page ${className}` : "page"} style={style}>
      {before}
      <h1 ref={headingRef} tabIndex={-1}>
        {heading ?? title}
      </h1>
      {children}
    </main>
  );
}
