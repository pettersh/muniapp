import { meResponse, pickLanguage, type Language, type MeResponse } from "@muni/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, OfflineError } from "./api";

export type SessionStatus = "loading" | "signedIn" | "signedOut" | "offline";

interface SessionValue {
  status: SessionStatus;
  me: MeResponse | null;
  /** Loads `/api/me` again. */
  reload(): Promise<void>;
  /** Replaces the user after a change, such as `PATCH /api/me`. */
  setMe(me: MeResponse): void;
  /**
   * Forgets the user. `signedOutByUser` is set when the user signed out themselves: they then go to
   * `/sign-in` without a page to come back to.
   */
  clear(options?: { signedOutByUser?: boolean }): void;
  signedOutByUser: boolean;
}

const SessionContext = createContext<SessionValue | null>(null);

/** The last known account language, so the sign-in page after a sign-out uses it (research R15). */
export const languageStorageKey = "muni.language";

export function storedLanguage(): Language | null {
  try {
    const value = localStorage.getItem(languageStorageKey);
    return value === "nb" || value === "en" ? value : null;
  } catch {
    return null;
  }
}

function deviceLanguages(): readonly string[] {
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/** The account's language when set, otherwise the device's (data-model.md "Language in use"). */
export function languageInUse(me: MeResponse | null): Language {
  return me?.language ?? storedLanguage() ?? pickLanguage(deviceLanguages());
}

/**
 * Holds the signed-in user from `GET /api/me`, and keeps the language in use applied. It reloads
 * when the app becomes visible again, so a name or language changed on another device shows
 * without a manual reload (FR-021).
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [me, setMeState] = useState<MeResponse | null>(null);
  const [signedOutByUser, setSignedOutByUser] = useState(false);

  const setMe = useCallback((value: MeResponse) => {
    setMeState(value);
    setStatus("signedIn");
    setSignedOutByUser(false);
    try {
      if (value.language) localStorage.setItem(languageStorageKey, value.language);
    } catch {
      // Storage may be unavailable; the language still applies for this visit.
    }
  }, []);

  const reload = useCallback(async () => {
    try {
      setMe(meResponse.parse(await api("/api/me", { redirectOnUnauthorized: false })));
    } catch (error) {
      if (error instanceof OfflineError) {
        // Offline: keep whoever is signed in (research R15).
        setStatus((current) => (current === "loading" ? "offline" : current));
      } else if (error instanceof ApiError && error.status === 401) {
        setMeState(null);
        setStatus("signedOut");
      } else {
        setStatus((current) => (current === "loading" ? "offline" : current));
      }
    }
  }, [setMe]);

  const clear = useCallback((options?: { signedOutByUser?: boolean }) => {
    setMeState(null);
    setStatus("signedOut");
    setSignedOutByUser(options?.signedOutByUser ?? false);
  }, []);

  useEffect(() => {
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  // Apply the language in use whenever the user or their choice changes.
  const language = languageInUse(me);
  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
    document.documentElement.lang = language;
  }, [i18n, language]);

  const value = useMemo(
    () => ({ status, me, reload, setMe, clear, signedOutByUser }),
    [status, me, reload, setMe, clear, signedOutByUser],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession outside SessionProvider");
  return value;
}
