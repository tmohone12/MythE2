import { createBrowserStore } from "./browser";
import { createRemoteStore, storageMode } from "./remote";
import type { AppStore } from "./types";

let storePromise: Promise<AppStore> | null = null;

export function getClientStore(): Promise<AppStore> {
  storePromise ??= storageMode().then((mode) => (mode === "database" ? createRemoteStore() : createBrowserStore()));
  return storePromise;
}
