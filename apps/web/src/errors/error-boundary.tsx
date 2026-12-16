import { pickLanguage, translations } from "@muni/shared";
import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "./reporter";

/**
 * The page shown instead of the app when React fails to render (feature 8 US8, contracts/screens.md
 * "The error page"). Its texts come straight from the translations bundled with the app, in the
 * device's language, not through i18next, which may be what failed. It holds no text of its own.
 */
function ErrorPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  const t = translations[pickLanguage(navigator.languages ?? [navigator.language])];
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="error-page">
      <h1 ref={heading} tabIndex={-1}>
        {t["errorPage.heading"]}
      </h1>
      <p>{t["errorPage.text"]}</p>
      <button type="button" className="button" onClick={() => window.location.reload()}>
        {t["errorPage.reload"]}
      </button>
    </main>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    reportError("render", error);
  }

  override render(): ReactNode {
    return this.state.failed ? <ErrorPage /> : this.props.children;
  }
}
