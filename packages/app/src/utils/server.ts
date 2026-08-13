import { createOpencodeClient } from "@opencode-ai/sdk/v2/client"
import { OpenCode, type OpenCodeClient } from "@opencode-ai/client/promise"
import type { ServerConnection } from "@/context/server"
import { decode64 } from "@/utils/base64"

type SessionDiscussSource = { start: number; end: number; text: string }

export type SessionDiscussInput = {
  sessionID: string
  id?: string
  prompt: {
    text: string
    files?: { uri: string; name?: string; description?: string; source?: SessionDiscussSource }[]
    agents?: { name: string; source?: SessionDiscussSource }[]
  }
  rounds: number
  model: { id: string; providerID: string; variant?: string }
  finalModel: { id: string; providerID: string; variant?: string }
}

export function authTokenFromCredentials(input: { username?: string; password: string }) {
  return btoa(`${input.username ?? "opencode"}:${input.password}`)
}

export function authFromToken(token: string | null) {
  const decoded = decode64(token ?? undefined)
  if (!decoded) return
  const separator = decoded.indexOf(":")
  if (separator === -1) return
  return {
    username: decoded.slice(0, separator) || "opencode",
    password: decoded.slice(separator + 1),
  }
}

export function createSdkForServer({
  server,
  ...config
}: Omit<NonNullable<Parameters<typeof createOpencodeClient>[0]>, "baseUrl"> & {
  server: ServerConnection.HttpBase
}) {
  const auth = (() => {
    if (!server.password) return
    return {
      Authorization: `Basic ${authTokenFromCredentials({ username: server.username, password: server.password })}`,
    }
  })()

  return createOpencodeClient({
    ...config,
    headers: {
      ...(config.headers instanceof Headers ? Object.fromEntries(config.headers.entries()) : config.headers),
      ...auth,
    },
    baseUrl: server.url,
  })
}

export function createApiForServer(input: {
  server: ServerConnection.HttpBase
  fetch?: typeof globalThis.fetch
}): ServerApi {
  const auth = input.server.password
    ? {
        Authorization: `Basic ${authTokenFromCredentials({
          username: input.server.username,
          password: input.server.password,
        })}`,
      }
    : undefined
  const current = OpenCode.make({
    baseUrl: input.server.url,
    fetch: input.fetch,
    headers: auth,
  })

  const discuss = async (value: SessionDiscussInput) => {
    // The app currently ships a pinned client package. Keep this new endpoint in a narrow adapter until that
    // package is regenerated, while still using the same authenticated server and session-location middleware.
    const request = input.fetch ?? globalThis.fetch
    const response = await request(
      new URL(`/api/session/${encodeURIComponent(value.sessionID)}/discuss`, input.server.url),
      {
        method: "POST",
        headers: {
          ...auth,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: value.id,
          prompt: value.prompt,
          rounds: value.rounds,
          model: value.model,
          finalModel: value.finalModel,
        }),
      },
    )
    if (response.ok) return
    const message = await response.text()
    throw new Error(message || `Discuss request failed with HTTP ${response.status}`)
  }

  return {
    ...current,
    session: {
      ...current.session,
      discuss,
    },
  }
}

export type ServerApi = OpenCodeClient & {
  readonly session: OpenCodeClient["session"] & {
    readonly discuss: (input: SessionDiscussInput) => Promise<void>
  }
}
