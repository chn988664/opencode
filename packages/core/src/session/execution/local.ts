import { Cause, Effect, Layer } from "effect"
import { KeyedMutex } from "../../effect/keyed-mutex"
import { LocationServiceMap } from "../../location-service-map"
import { makeGlobalNode } from "../../effect/app-node"
import { SessionRunCoordinator } from "../run-coordinator"
import { SessionRunner } from "../runner"
import { SessionSchema } from "../schema"
import { SessionStore } from "../store"
import { SessionExecution } from "../execution"

/** Current-process routing for implicit-local Locations. Future remote placement belongs here. */
const layer = Layer.effect(
  SessionExecution.Service,
  Effect.gen(function* () {
    const store = yield* SessionStore.Service
    const locations = yield* LocationServiceMap.Service
    const locks = KeyedMutex.makeUnsafe<SessionSchema.ID>()
    const exclusiveActive = new Set<SessionSchema.ID>()
    const coordinator = yield* SessionRunCoordinator.make<SessionSchema.ID, SessionRunner.RunError>({
      drain: Effect.fnUntraced(function* (sessionID: SessionSchema.ID, force) {
        const session = yield* store.get(sessionID)
        if (!session) return yield* Effect.die(`Session not found: ${sessionID}`)
        return yield* locks.withLock(sessionID)(
          SessionRunner.Service.use((runner) => runner.run({ sessionID, force })).pipe(
            Effect.provide(locations.get(session.location)),
            Effect.tapCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.void
                : Effect.logError("Failed to drain Session", cause).pipe(Effect.annotateLogs({ sessionID })),
            ),
          ),
        )
      }),
    })

    const exclusive = <A, E, R>(sessionID: SessionSchema.ID, effect: Effect.Effect<A, E, R>) =>
      Effect.sync(() => exclusiveActive.add(sessionID)).pipe(
        // Discuss and normal SessionExecution now share this lock, so a parent cannot be resumed while its
        // orchestration is switching agents, admitting prompts, or creating participant sessions.
        Effect.andThen(locks.withLock(sessionID)(effect)),
        Effect.ensuring(Effect.sync(() => exclusiveActive.delete(sessionID))),
      )

    return SessionExecution.Service.of({
      active: Effect.map(coordinator.active, (ids) => new Set([...ids, ...exclusiveActive])),
      interrupt: coordinator.interrupt,
      resume: coordinator.run,
      wake: coordinator.wake,
      exclusive,
      exclusiveActive: (sessionID) => Effect.sync(() => exclusiveActive.has(sessionID)),
    })
  }),
)

export const node = makeGlobalNode({
  service: SessionExecution.Service,
  layer,
  deps: [SessionStore.node, LocationServiceMap.node],
})

export * as SessionExecutionLocal from "./local"
