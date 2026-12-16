import { AsyncLocalStorage } from "node:async_hooks";
import type { GenericEndpointContext } from "better-auth";

/**
 * What the sign-in callback knows about the person while Better Auth handles it (feature 7b
 * research R2). Better Auth takes the Microsoft subject out of the user data before the user
 * create hook runs, so `validateUserInfo`, which runs just before it in the same callback, puts the
 * subject and the endpoint context here for the hook to read. One scope per call to Better Auth's
 * handler, so two sign-ins never see each other's values. Nothing here is logged.
 */
export interface SignInScope {
  /** The Microsoft subject: the account ID Better Auth looks the person up by. */
  subject?: string;
  /** The callback's endpoint context, to set the join pass cookie and read the handoff cookie. */
  endpoint?: GenericEndpointContext;
}

const storage = new AsyncLocalStorage<SignInScope>();

/** Runs one call to Better Auth's handler in a scope of its own. */
export function runInSignInScope<T>(fn: () => T): T {
  return storage.run({}, fn);
}

/** The scope of the request being handled, or an empty one outside Better Auth's handler. */
export function signInScope(): SignInScope {
  return storage.getStore() ?? {};
}
