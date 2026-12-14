import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-aria-components";
import { useLocation } from "react-router";
import { Icon } from "./icon";

let firstPageShown = false;

/** For tests: treat the next page as the first one after loading. */
export function resetPageFocus(): void {
  firstPageShown = false;
}

/**
 * A page: its `h1`, and the document title. On every route change after the first page, focus
 * moves to the `h1`, so screen readers announce the new page (research R15, FR-035). A page below
 * home has an arrow back to its parent page (feature 3b research R7, FR-011).
 */
export function Page({
  title,
  heading,
  children,
  className,
  style,
  back,
  actions,
  hideHeading = false,
  headingInBar = false,
  titleBelowBar = false,
  subtitle,
}: {
  /** The document title, before " – Muni". */
  title: string;
  /** The `h1`; defaults to the title. */
  heading?: ReactNode;
  children?: ReactNode;
  /** Added to the page's class, such as `page-list`. */
  className?: string;
  style?: CSSProperties;
  /** The parent page's route: an icon-only "Back" link to it is shown at the top left. */
  back?: string;
  /** Icon controls at the top right, such as a menu. */
  actions?: ReactNode;
  /** Keeps the `h1` for screen readers only, as on the home page (FR-024). */
  hideHeading?: boolean;
  /** Puts the `h1` in the bar, between the arrow and the actions, as on a list (Microsoft To Do). */
  headingInBar?: boolean;
  /**
   * A large `h1` below the bar, in the page's color, as on My Day, Important and Planned in
   * Microsoft To Do (feature 5 research R8, FR-007, FR-039).
   */
  titleBelowBar?: boolean;
  /** Secondary text below a title below the bar, such as today's date on My Day. */
  subtitle?: ReactNode;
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

  const h1 = (
    <h1
      ref={headingRef}
      tabIndex={-1}
      className={
        hideHeading
          ? "visually-hidden"
          : headingInBar
            ? "page-bar-heading"
            : titleBelowBar
              ? "page-title-below"
              : undefined
      }
    >
      {heading ?? title}
    </h1>
  );
  const inBar = headingInBar && !hideHeading;

  return (
    <main className={className ? `page ${className}` : "page"} style={style}>
      {back || actions ? (
        <div className="page-bar">
          {back ? (
            <Link href={back} className="icon-button back-button" aria-label={t("common.back")}>
              <Icon name="arrowLeft" />
            </Link>
          ) : null}
          {inBar ? h1 : null}
          {actions ? <div className="page-actions">{actions}</div> : null}
        </div>
      ) : null}
      {inBar && (back || actions) ? null : titleBelowBar && subtitle ? (
        <div className="page-title-group">
          {h1}
          <p className="page-subtitle">{subtitle}</p>
        </div>
      ) : (
        h1
      )}
      {children}
    </main>
  );
}
