import {
  createOpencodeClient,
  type AgentPartInput,
  type FilePartInput,
  type TextPartInput,
} from "@opencode-ai/sdk/v2/client"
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
  // V1 consumes the same fully resolved parts as a normal prompt so files,
  // images, and agent mentions retain their native decoding behavior. The V2
  // adapter intentionally omits this compatibility-only field.
  legacyParts?: (TextPartInput | FilePartInput | AgentPartInput)[]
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
  const generated = createOpencodeClient({
    baseUrl: input.server.url,
    fetch: input.fetch,
    headers: auth,
    throwOnError: true,
  })

  // The generated V2 SDK now owns this endpoint. Keep the adapter only for the app's legacy-compatible API shape;
  // request encoding, status handling, authentication, and cancellation remain centralized in the SDK.
  const discuss = async (value: SessionDiscussInput) => {
    await generated.v2.session.discuss({
      sessionID: value.sessionID,
      id: value.id,
      prompt: value.prompt,
      rounds: value.rounds,
      model: value.model,
      finalModel: value.finalModel,
    })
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
