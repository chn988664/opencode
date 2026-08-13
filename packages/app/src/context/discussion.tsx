import { createSimpleContext } from "@opencode-ai/ui/context"
import { createMemo, startTransition } from "solid-js"
import { createStore } from "solid-js/store"
import { useModels, type ModelKey as AvailableModelKey } from "@/context/models"
import { useLocal } from "@/context/local"
import { useSDK } from "@/context/sdk"
import { useServerSDK } from "@/context/server-sdk"
import { Persist, persisted } from "@/utils/persist"
import type { ModelKey, ModelSelection } from "./local"

const MIN_ROUNDS = 1
const MAX_ROUNDS = 10
const DEFAULT_ROUNDS = 3

type Saved = {
  rounds: number
  model?: ModelKey
}

const clampRounds = (value: number) => Math.min(MAX_ROUNDS, Math.max(MIN_ROUNDS, Math.trunc(value)))

const migrate = (value: unknown): Saved => {
  if (!value || typeof value !== "object") return { rounds: DEFAULT_ROUNDS }
  const item = value as { rounds?: unknown; model?: unknown }
  const rounds =
    typeof item.rounds === "number" && Number.isFinite(item.rounds) ? clampRounds(item.rounds) : DEFAULT_ROUNDS
  const model =
    item.model && typeof item.model === "object"
      ? (item.model as { providerID?: unknown; modelID?: unknown; variant?: unknown })
      : undefined
  if (typeof model?.providerID !== "string" || typeof model.modelID !== "string") return { rounds }
  return {
    rounds,
    model: {
      providerID: model.providerID,
      modelID: model.modelID,
      variant: typeof model.variant === "string" ? model.variant : undefined,
    },
  }
}

export const { use: useDiscussion, provider: DiscussionProvider } = createSimpleContext({
  name: "Discussion",
  init: () => {
    const sdk = useSDK()
    const serverSDK = useServerSDK()
    const models = useModels()
    const local = useLocal()

    const [saved, setSaved] = persisted(
      {
        ...Persist.serverWorkspace(serverSDK().scope, sdk().directory, "discussion-selection", [
          "discussion-selection.v1",
        ]),
        migrate,
      },
      createStore<Saved>({ rounds: DEFAULT_ROUNDS }),
    )

    // This selection is intentionally independent from Local.model: Local.model is the parent session's final
    // model, while this model is the optional peer used during the intermediate discussion rounds.
    const valid = (key: AvailableModelKey) => {
      const item = models.find(key)
      return !!item && models.visible(key)
    }

    const current = () => {
      const selected = saved.model
      if (selected && valid(selected)) return models.find(selected)
      const primary = local.model.current()
      const fallback = models.list().find((item) => {
        if (!models.visible({ providerID: item.provider.id, modelID: item.id })) return false
        // Keep the two roles independent by default; an explicit persisted selection may still intentionally reuse
        // the final model when only one configured model is available or the user chooses it.
        return primary?.provider.id !== item.provider.id || primary.id !== item.id
      })
      return fallback ?? models.list().find((item) => models.visible({ providerID: item.provider.id, modelID: item.id }))
    }

    const recent = createMemo(() =>
      models.recent
        .list()
        .filter(valid)
        .map(models.find)
        .filter((item): item is NonNullable<ReturnType<typeof models.find>> => item !== undefined),
    )

    const model: ModelSelection = {
      ready: models.ready,
      current,
      recent,
      list: models.list,
      cycle(direction: 1 | -1) {
        const items = recent()
        const selected = current()
        if (!selected || items.length === 0) return
        const index = items.findIndex((item) => item.provider.id === selected.provider.id && item.id === selected.id)
        if (index === -1) return
        const next = items[(index + direction + items.length) % items.length]
        if (!next) return
        model.set({ providerID: next.provider.id, modelID: next.id })
      },
      set(item, options) {
        void startTransition(() => {
          setSaved(
            "model",
            item
              ? {
                  providerID: item.providerID,
                  modelID: item.modelID,
                  variant: item.variant,
                }
              : undefined,
          )
          if (item && options?.recent) models.recent.push(item)
        })
      },
      visible(item) {
        return models.visible(item)
      },
      setVisibility(item, visible) {
        models.setVisibility(item, visible)
      },
      variant: {
        configured: () => undefined,
        selected: () => saved.model?.variant,
        current() {
          const available = this.list()
          const selected = this.selected()
          if (selected && available.includes(selected)) return selected
          const item = current()
          if (!item) return undefined
          const stored = models.variant.get({ providerID: item.provider.id, modelID: item.id })
          if (stored && available.includes(stored)) return stored
          return undefined
        },
        list() {
          const item = current()
          return item?.variants ? Object.keys(item.variants) : []
        },
        set(value) {
          const item = current()
          if (!item) return
          setSaved("model", {
            providerID: item.provider.id,
            modelID: item.id,
            variant: value,
          })
          models.variant.set({ providerID: item.provider.id, modelID: item.id }, value)
        },
        cycle() {
          const available = this.list()
          if (available.length === 0) return
          const selected = this.current()
          const next = selected ? available[(available.indexOf(selected) + 1) % available.length] : available[0]
          this.set(next)
        },
      },
    }

    return {
      rounds: () => clampRounds(saved.rounds),
      setRounds(value: number) {
        if (!Number.isFinite(value)) return
        setSaved("rounds", clampRounds(value))
      },
      model,
    }
  },
})
