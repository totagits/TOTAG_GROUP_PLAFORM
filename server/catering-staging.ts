import express from "express";
import path from "node:path";
import { getRuntimeConfig } from "./core/config";

const config = getRuntimeConfig();
const database = new URL(config.DATABASE_URL);
if (process.env.APP_ENV !== "codex-staging" ||
    !process.env.KITCHEN_STAGING_DATABASE_HOST ||
    database.hostname !== process.env.KITCHEN_STAGING_DATABASE_HOST) {
  throw new Error("Kitchen staging requires its designated PostgreSQL host");
}

const [{ pool }, { default: cateringRoutes }, kitchen] = await Promise.all([
  import("./db"),
  import("./cateringRoutes"),
  import("./kitchenRoutes"),
]);
const app = express().disable("x-powered-by");
app.get("/health/ready", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ready: true, application: "catering-staging" });
  } catch {
    res.status(503).json({ ready: false });
  }
});
app.post("/api/kitchen/payments/soxara/test-webhook",
  express.raw({ type: "application/json", limit: "64kb" }), kitchen.kitchenSoxaraTestWebhook);
app.use(express.json({ limit: "10mb" }));
// The staging proxy uses Authorization for Basic auth, separately from staff sessions.
app.use(["/api/kitchen", "/api/catering"], (req, _res, next) => {
  const staffAuthorization = req.get("X-Catering-Authorization");
  if (staffAuthorization !== undefined) req.headers.authorization = staffAuthorization;
  next();
});
app.use("/api/kitchen", kitchen.default);
app.use("/api/catering", cateringRoutes);
app.use("/api", (_req, res) => res.sendStatus(404));

const publicDirectory = path.resolve("dist/public");
app.use(express.static(publicDirectory));
app.get(["/", "/catering", "/catering/*"], (_req, res) => {
  res.set("Cache-Control", "no-store").sendFile(path.join(publicDirectory, "index.html"));
});
app.use((_req, res) => res.sendStatus(404));
app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = error.status === 400 || error.status === 413 ? error.status : 500;
  res.status(status).json({ error: "Unable to process the request" });
});
app.listen(config.PORT, config.HOST);
