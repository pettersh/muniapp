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
import { accountIsGone, forgetAccount } from "./store/account";
import { Announcer } from "./components/announcer";
import { SyncBanner } from "./components/sync-banner";
import { SyncMessages } from "./components/sync-messages";
import { AdminPage } from "./pages/admin-page";
import { UsagePage } from "./pages/usage-page";
import { HomePage } from "./pages/home-page";
import { ImportantPage } from "./pages/important-page";
import { MyDayPage } from "./pages/my-day-page";
import { PlannedPage } from "./pages/planned-page";
import { DeleteAccountPage } from "./pages/delete-account-page";
import { InvitePage, InviteRoute } from "./pages/invite-page";
import { JoinPage } from "./pages/join-page";
import { WelcomePage, WelcomeRoute } from "./pages/welcome-page";
import { MembersPage } from "./pages/members-page";
import { ListPage } from "./pages/list-page";
import { TaskPage } from "./pages/task-page";
import { SettingsPage } from "./pages/settings-page";
import { SignInPage } from "./pages/sign-in-page";
import { SessionProvider, useSession } from "./session";
import { TodayProvider } from "./lists/today";
import { ReminderTimesProvider } from "./reminders/times-context";
import { startLive } from "./store/live";
import { startSync } from "./store/sync";
import { NotificationNavigation } from "./notifications/navigate";
import { refreshSubscription } from "./notifications/subscribe";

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
  const { status, signedOutByUser, signInInfo, me } = useSession();
  const location = useLocation();
  if (status === "signedOut" && signedOutByUser) {
    return <Navigate to={signInInfo ? `/sign-in?info=${signInInfo}` : "/sign-in"} replace />;
  }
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
    const stopSync = startSync();
    // Live updates while the app is visible (feature 4 contracts/live-updates.md).
    const stopLive = startLive();
    return () => {
      stopLive();
      stopSync();
    };
  }, [active]);
  // The device's push subscription, sent again at start and when the app comes online (feature 6
  // contracts/local-store.md).
  const { i18n } = useTranslation();
  const language = i18n.language === "nb" ? "nb" : "en";
  useEffect(() => {
    if (status !== "signedIn") return;
    void refreshSubscription(language);
    const onOnline = () => void refreshSubscription(language);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [status, language]);
  return null;
}

function UnauthorizedRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useSession();
  useEffect(() => {
    let checking = false;
    setUnauthorizedHandler(() => {
      if (location.pathname === "/sign-in" || checking) return;
      checking = true;
      void (async () => {
        // A deleted account takes its data from the device; otherwise the session expired, and
        // the outbox waits for the next sign-in (feature 4 FR-036).
        if (await accountIsGone()) {
          await forgetAccount();
          session.clear({ info: "accountDeleted" });
          return;
        }
        session.clear();
        const next = `${location.pathname}${location.search}`;
        navigate(`/sign-in?next=${encodeURIComponent(next)}`, { replace: true });
      })();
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
          <TodayProvider>
            <ReminderTimesProvider>
              <UnauthorizedRedirect />
              <SyncRunner />
              <NotificationNavigation />
              <SyncBanner />
              <Routes>
                <Route path="/sign-in" element={<SignInPage />} />
                {/* Outside the session guard: a person without an account has none (feature 7b). */}
                <Route path="/join" element={<JoinPage />} />
                <Route
                  path="/welcome"
                  element={
                    <WelcomeRoute>
                      <WelcomePage />
                    </WelcomeRoute>
                  }
                />
                <Route
                  path="/"
                  element={
                    <RequireSession>
                      <HomePage />
                    </RequireSession>
                  }
                />
                <Route
                  path="/my-day"
                  element={
                    <RequireSession>
                      <MyDayPage />
                    </RequireSession>
                  }
                />
                <Route
                  path="/important"
                  element={
                    <RequireSession>
                      <ImportantPage />
                    </RequireSession>
                  }
                />
                <Route
                  path="/planned"
                  element={
                    <RequireSession>
                      <PlannedPage />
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
                  path="/lists/:listId/members"
                  element={
                    <RequireSession>
                      <MembersPage />
                    </RequireSession>
                  }
                />
                <Route
                  path="/invite"
                  element={
                    <InviteRoute>
                      <RequireSession>
                        <InvitePage />
                      </RequireSession>
                    </InviteRoute>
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
                  path="/settings/delete-account"
                  element={
                    <RequireSession>
                      <DeleteAccountPage />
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
                <Route
                  path="/admin/usage"
                  element={
                    <RequireSession>
                      <UsagePage />
                    </RequireSession>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <SyncMessages />
              <Announcer />
            </ReminderTimesProvider>
          </TodayProvider>
        </SessionProvider>
      </RouterProvider>
    </I18nProvider>
  );
}
