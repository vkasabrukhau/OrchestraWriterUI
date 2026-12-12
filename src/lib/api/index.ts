import { httpApi } from "./http";
import type { ApiClient } from "./types";

/** The client every page talks to: the Hono API under /api (see http.ts). */
export const api: ApiClient = httpApi;
export type { ApiClient, ExportMp4Options } from "./types";
export { ApiRequestError, AuthRequiredError, onAuthRequired, errorMessage } from "./errors";
