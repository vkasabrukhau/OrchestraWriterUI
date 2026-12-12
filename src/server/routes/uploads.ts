// POST /api/uploads: a presigned S3 PUT for a score, recording or export.
// The key lands under users/<uid>/projects/<pid>/...; the register routes later
// accept only keys of that shape. The file's size is required: it is checked
// against the per-kind limit and signed into the URL.
import { Hono } from "hono";
import type { UploadKind } from "@/shared/api";
import * as uploads from "../services/uploads";
import { ValidationError } from "../errors";
import { requireUser, type AuthEnv } from "./session";
import { idValue, jsonBody, num, oneOf, str } from "./validate";

export const uploadsRoutes = new Hono<AuthEnv>();

uploadsRoutes.use("*", requireUser);

const KINDS: readonly UploadKind[] = ["score", "audio", "export"];

uploadsRoutes.post("/", async (c) => {
  const body = await jsonBody(c);
  const kind = oneOf(body.kind, "kind", KINDS);
  const bytes = num(body.bytes, "bytes", { min: 1 });
  if (!Number.isInteger(bytes)) throw new ValidationError("bytes must be a whole number");
  const target = await uploads.createUpload(c.get("userId"), {
    kind,
    filename: str(body.filename, "filename", { min: 1, max: 255 }),
    contentType: str(body.contentType, "contentType", { min: 1, max: 200 }),
    projectId: idValue(body.projectId, "projectId"),
    bytes,
  });
  return c.json(target);
});
