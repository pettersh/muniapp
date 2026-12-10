import { useEffect, useRef, type ReactNode } from "react";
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
}: {
  /** The document title, before " – Muni". */
  title: string;
  /** The `h1`; defaults to the title. */
  heading?: ReactNode;
  children?: ReactNode;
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
    <main className="page">
      <h1 ref={headingRef} tabIndex={-1}>
        {heading ?? title}
      </h1>
      {children}
    </main>
  );
}
