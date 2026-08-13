import { Effect } from "effect"
import { HttpApiBuilder } from "effect/unstable/httpapi"
import { Api } from "../api"

export const HealthHandler = HttpApiBuilder.group(Api, "server.health", (handlers) =>
  handlers.handle("health.get", () =>
    // The desktop app may reach this handler on a server that also keeps V1 compatibility routes.
    // Return a stable marker so Discuss is not accidentally routed through the V1 adapter.
    Effect.succeed({ healthy: true as const, protocol: "v2" as const }),
  ),
)
