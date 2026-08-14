#!/usr/bin/env bun
import { $ } from "bun"
import { rm } from "node:fs/promises"

import { buildCliToResources, resolveChannel } from "./utils"

const channel = resolveChannel()
await $`bun ./scripts/copy-icons.ts ${channel}`
await $`bun ./scripts/copy-metainfo.ts ${channel}`

await $`cd ../opencode && bun script/build-node.ts`
// Only explicit V2 development builds need the standalone CLI. Compare uses
// the normal packaged V1 sidecar and must not depend on V2 service startup.
if (channel === "dev") await buildCliToResources()
if (channel !== "dev") {
  // Remove exact leftovers from a previous dev or cross-platform build. The
  // packaging exclude remains defense in depth, but non-dev resources should
  // not retain a stale executable that their runtime can never use.
  await Promise.all([
    rm("resources/opencode-cli", { force: true }),
    rm("resources/opencode-cli.exe", { force: true }),
  ])
}
