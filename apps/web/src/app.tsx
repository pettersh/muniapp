import { useEffect, type ReactNode } from "react";
import { RouterProvider } from "react-aria-components";
import { Navigate, Route, Routes, useHref, useLocation, useNavigate } from "react-router";
import { setUnauthorizedHandler } from "./api";
import { OfflineNotice } from "./components/offline-notice";
import { AdminPage } from "./pages/admin-page";
import { HomePage } from "./pages/home-page";
import { SettingsPage } from "./pages/settings-page";
import { SignInPage } from "./pages/sign-in-page";
import { SessionProvider, useSession } from "./session";

/**
 * A page that needs a session. Without one, the user goes to `/sign-in?next=<path>`, and no other
 * content is shown (AC-09). Offline, a signed-in user stays (research R15).
 */
function RequireSession({ children }: { children: ReactNode }) {
  const { status, signedOutByUser } = useSession();
  const location = useLocation();
  if (status === "signedOut" && signedOutByUser) return <Navigate to="/sign-in" replace />;
  if (status === "signedOut") {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/sign-in?next=${encodeURIComponent(next)}`} replace />;
  }
  if (status !== "signedIn") return null;
  return children;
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
  return (
    <RouterProvider navigate={(to) => void navigate(to)} useHref={useHref}>
      <SessionProvider>
        <UnauthorizedRedirect />
        <OfflineNotice />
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
      </SessionProvider>
    </RouterProvider>
  );
}
