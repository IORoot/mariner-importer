import { defineConfig } from "vitest/config";

// Only this project's own: `.samples` holds other people's code, tests and all, which is only ever read.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
