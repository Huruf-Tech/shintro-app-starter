import type { TWorkerApp } from "@/lib/apps/worker.ts";
import { endpoints } from "./endpoints.ts";
import { hooks } from "./hooks.ts";
import { screenApi, settingsScreen } from "./screens.ts";
import { eraseStore } from "./settings.ts";

/**
 * Example CRM: an internal app in the standard layout, for developers to copy. Sends each paid order to a
 * service with the merchant's own sealed API key, takes the service's signed webhooks, and has one settings
 * screen on the dashboard's screen kit. Everything it keeps is deleted on uninstall and store erase.
 */
export const app: TWorkerApp = {
  hooks,
  endpoints,
  screens: { "/settings": () => settingsScreen() },
  screenApi,
  lifecycle: { "app/uninstalled": eraseStore, "privacy/store-erase": eraseStore },
};
