import { $ } from "bun"
import { chmod, copyFile } from "node:fs/promises"
import { join } from "node:path"

export type Channel = "dev" | "beta" | "prod" | "compare"

export function resolveChannel(): Channel {
  const raw = Bun.env.OPENCODE_CHANNEL
  if (raw === "dev" || raw === "beta" || raw === "prod" || raw === "compare") return raw
  return "dev"
}

export const CLI_BINARIES: Array<{ rustTarget: string; package: string; os: string; cpu: string }> = [
  {
    rustTarget: "aarch64-apple-darwin",
    package: "@opencode-ai/cli-darwin-arm64",
    os: "darwin",
    cpu: "arm64",
  },
  {
    rustTarget: "x86_64-apple-darwin",
    package: "@opencode-ai/cli-darwin-x64-baseline",
    os: "darwin",
    cpu: "x64",
  },
  {
    rustTarget: "aarch64-pc-windows-msvc",
    package: "@opencode-ai/cli-windows-arm64",
    os: "win32",
    cpu: "arm64",
  },
  {
    rustTarget: "x86_64-pc-windows-msvc",
    package: "@opencode-ai/cli-windows-x64-baseline",
    os: "win32",
    cpu: "x64",
  },
  {
    rustTarget: "x86_64-unknown-linux-gnu",
    package: "@opencode-ai/cli-linux-x64-baseline",
    os: "linux",
    cpu: "x64",
  },
  {
    rustTarget: "aarch64-unknown-linux-gnu",
    package: "@opencode-ai/cli-linux-arm64",
    os: "linux",
    cpu: "arm64",
  },
]

export const RUST_TARGET = Bun.env.RUST_TARGET

function nativeTarget() {
  const { platform, arch } = process
  if (platform === "darwin") return arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin"
  if (platform === "win32") return arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc"
  if (platform === "linux") return arch === "arm64" ? "aarch64-unknown-linux-gnu" : "x86_64-unknown-linux-gnu"
  throw new Error(`Unsupported platform: ${platform}/${arch}`)
}

export function getCurrentCli(target = RUST_TARGET ?? nativeTarget()) {
  const binaryConfig = CLI_BINARIES.find((item) => item.rustTarget === target)
  if (!binaryConfig) throw new Error(`CLI configuration not available for target '${target}'`)

  return binaryConfig
}

export async function buildCliToResources() {
  const cli = getCurrentCli()
  const cliDirectory = join(import.meta.dir, "../../cli")
  const target = RUST_TARGET ?? nativeTarget()

  // Build from the workspace so the packaged sidecar always matches the
  // current source. The published CLI package and its old `opencode2` binary
  // name no longer match this repository's `lildax` CLI.
  if (cli.rustTarget === target) {
    if (cli.package.endsWith("-baseline")) {
      await $`bun run script/build.ts --single --baseline --skip-install`.cwd(cliDirectory)
    } else {
      await $`bun run script/build.ts --single --skip-install`.cwd(cliDirectory)
    }
  } else {
    // A cross-target desktop build needs the complete CLI target set because
    // the CLI build script selects its output targets from the host process.
    await $`bun run script/build.ts --skip-install`.cwd(cliDirectory)
  }

  const targetName = `cli-${cli.os === "win32" ? "windows" : cli.os}-${cli.cpu}${cli.package.endsWith("-baseline") ? "-baseline" : ""}`
  const binary = join(cliDirectory, "dist", targetName, "bin", cli.os === "win32" ? "lildax.exe" : "lildax")
  const dest = windowsify("resources/opencode-cli", cli.os)
  await copyFile(binary, dest)
  if (cli.os !== "win32") await chmod(dest, 0o755)
  if (cli.os === "win32" && process.platform === "win32" && process.env.GITHUB_ACTIONS === "true") {
    await $`pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File ../../script/sign-windows.ps1 ${dest}`
  }
  if (cli.os === "darwin" && process.platform === "darwin") await $`codesign --force --sign - ${dest}`

  console.log(`Copied local ${cli.rustTarget} CLI to ${dest}`)
}

export function windowsify(path: string, platform = process.platform) {
  if (path.endsWith(".exe")) return path
  return `${path}${platform === "win32" ? ".exe" : ""}`
}
