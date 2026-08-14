#!/usr/bin/env bun
import { $ } from "bun"

import { buildCliToResources, resolveChannel } from "./utils"

const channel = resolveChannel()
await $`bun ./scripts/copy-icons.ts ${channel}`
await $`bun ./scripts/copy-metainfo.ts ${channel}`

await $`cd ../opencode && bun script/build-node.ts`
// Both dev and compare launch the V2 background service through the bundled
// CLI. Release channels keep their existing packaging path and do not need
// this executable in the application resources.
if (channel === "dev" || channel === "compare") await buildCliToResources()
