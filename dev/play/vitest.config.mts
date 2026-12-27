// ABOUTME: Vitest configuration for the tests in dev/play, which the app's own test run leaves out.
// ABOUTME: Run with: npx vitest run --config dev/play/vitest.config.mts
import { fileURLToPath } from "url";
import { mergeConfig } from "vitest/config";
import appConfig from "../../vitest.config.mts";

const config = mergeConfig(appConfig, {
  test: { root: fileURLToPath(new URL("../..", import.meta.url)) },
});
config.test.include = ["dev/play/**/*.test.ts"];

export default config;
