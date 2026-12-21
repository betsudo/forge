import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
  accountId: "3244a89b22728bb80d312fc329a4b278",
  worker: {
    name: "forge-registry",
    compatibilityDate: "2026-12-15",
    entrypoint,
    domains: ["zkir.download"],
    env: {
      EXTERNAL_ORIGIN: bindings.text("https://zkir.download"),
      OWNER_GITHUB_ID: bindings.text("102033808"),
      ADMIN_GITHUB_ID: bindings.text("102033808"),
      BILLING_ENABLED: bindings.text("false"),
      DB: bindings.d1({ id: "516b79cc-0891-457b-8a52-ea1bb200034c", name: "forge-registry" }),
      ARTIFACTS: bindings.r2({ name: "forge-registry-artifacts" }),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      SERVER_SECRET: bindings.secret(),
    },
  },
});
