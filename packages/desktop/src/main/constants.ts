import { app } from "electron"

type Channel = "dev" | "beta" | "prod" | "compare"
const raw = import.meta.env.OPENCODE_CHANNEL
export const CHANNEL: Channel = raw === "dev" || raw === "beta" || raw === "prod" || raw === "compare" ? raw : "dev"

// Compare is an internal build with no release channel. Disabling its updater
// prevents it from checking or installing official OpenCode updates.
export const UPDATER_ENABLED = app.isPackaged && CHANNEL !== "dev" && CHANNEL !== "compare"
