import { useEffect, type ReactNode } from "react";
import { I18nProvider, RouterProvider } from "react-aria-components";
import {
  Navigate,
  Route,
  Routes,
  useHref,
  useLocation,
  useNavigate,
  type NavigateOptions,
} from "react-router";
import { useTranslation } from "react-i18next";
import { setUnauthorizedHandler } from "./api";
import { Announcer } from "./components/announcer";
import { SyncBanner } from "./components/sync-banner";
import { SyncMessages } from "./components/sync-messages";
import { AdminPage } from "./pages/admin-page";
import { HomePage } from "./pages/home-page";
import { ListPage } from "./pages/list-page";
import { TaskPage } from "./pages/task-page";
import { SettingsPage } from "./pages/settings-page";
import { SignInPage } from "./pages/sign-in-page";
import { SessionProvider, useSession } from "./session";
import { startSync } from "./store/sync";

// React Aria's links pass `routerOptions`, such as `{ replace: true }`, on to React Router.
declare module "react-aria-components" {
  interface RouterConfig {
    routerOptions: NavigateOptions;
  }
}

/**
 * A page that needs a session. Without one, the user goes to `/sign-in?next=<path>`, and no other
 * content is shown (AC-09). Offline, a signed-in user stays (research R15), and a user stored with
 * the device's copy can start the app without a connection.
 */
function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { status, signedOutByUser, me } = useSession();
  const location = useLocation();
  if (status === "signedOut" && signedOutByUser) return <Navigate to="/sign-in" replace />;
  if (status === "signedOut") {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/sign-in?next=${encodeURIComponent(next)}`} replace />;
  }
  // Offline with the user stored on the device: the app works from the device's copy (FR-027).
  if (status === "offline" && me) return children;
  if (status === "offline") {
    return (
      <main className="page">
        <h1>{t("app.name")}</h1>
        <p>{t("offline.firstStart")}</p>
      </main>
    );
  }
  if (status !== "signedIn") return null;
  return children;
}

/**
 * Runs the sync engine while a user is signed in, or offline with a stored user, and stops it on
 * sign-out (research R11). The session has made sure the device's copy is this user's first.
 */
function SyncRunner() {
  const { status, me } = useSession();
  const active = status === "signedIn" || (status === "offline" && me !== null);
  useEffect(() => {
    if (!active) return;
    return startSync();
  }, [active]);
  return null;
}

function UnauthorizedRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useSession();
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (location.pathname === "/sign-in") return;
      session.clear();
      const next = `${location.pathname}${location.search}`;
      navigate(`/sign-in?next=${encodeURIComponent(next)}`, { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate, location, session]);
  return null;
}

/** The app's routes, inside any router (BrowserRouter in the app, MemoryRouter in tests). */
export function App() {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  // React Aria's calendar and dates follow the language in use.
  const locale = i18n.language === "nb" ? "nb-NO" : "en-GB";
  return (
    <I18nProvider locale={locale}>
      <RouterProvider navigate={(to, options) => void navigate(to, options)} useHref={useHref}>
        <SessionProvider>
          <UnauthorizedRedirect />
          <SyncRunner />
          <SyncBanner />
          <Routes>
            <Route path="/sign-in" element={<SignInPage />} />
            <Route
              path="/"
              element={
                <RequireSession>
                  <HomePage />
                </RequireSession>
              }
            />
            <Route
              path="/lists/:listId"
              element={
                <RequireSession>
                  <ListPage />
                </RequireSession>
              }
            />
            <Route
              path="/lists/:listId/tasks/:taskId"
              element={
                <RequireSession>
                  <TaskPage />
                </RequireSession>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireSession>
                  <SettingsPage />
                </RequireSession>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireSession>
                  <AdminPage />
                </RequireSession>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <SyncMessages />
          <Announcer />
        </SessionProvider>
      </RouterProvider>
    </I18nProvider>
  );
}
