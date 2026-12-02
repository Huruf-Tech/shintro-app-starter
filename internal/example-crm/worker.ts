import { workerApp } from "@/lib/apps/worker.ts";
import { app } from "./src/app.ts";

/** Attaches the app to Shintro's app runtime. Everything it does is in src/ (see README.md). */
export default workerApp(app);
