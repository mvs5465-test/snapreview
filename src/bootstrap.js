import { startTracing } from "./tracing.js";

await startTracing();
await import("./server.js");
