// Locating the vault and reading or writing files inside it.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StrideError } from "./errors.ts";

/**
 * The vault root. In order: an explicit path, the STRIDE_VAULT environment variable,
 * then the folder three levels above this file (it lives in `.agents/scripts/lib/`).
 * Never the working directory: agents run scripts from anywhere.
 */
export function vaultRoot(explicit?: string): string {
  const candidate = explicit ?? process.env.STRIDE_VAULT ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const root = resolve(candidate);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new StrideError("vault_not_found", `The vault folder doesn't exist: ${root}`, "Run the script from inside a Stride vault, or set STRIDE_VAULT.");
  }
  return root;
}

/**
 * Resolve a vault-relative path, refusing anything that escapes the vault
 * (an absolute path or `..` in a config folder setting).
 */
export function inVault(root: string, ...parts: string[]): string {
  for (const part of parts) {
    if (isAbsolute(part)) {
      throw new StrideError("path_outside_vault", `Expected a path inside the vault, got an absolute path: ${part}`, "Use a folder name relative to the vault in .agents/config.json.");
    }
  }
  const full = resolve(root, ...parts);
  const rel = relative(root, full);
  if (rel === ".." || rel.startsWith(".." + "/") || rel.startsWith("..\\") || isAbsolute(rel)) {
    throw new StrideError("path_outside_vault", `This path points outside the vault: ${join(...parts)}`, "Use a folder name relative to the vault in .agents/config.json.");
  }
  return full;
}

/** The path relative to the vault root, with forward slashes (TaskNotes' task id form). */
export function vaultRelative(root: string, path: string): string {
  return relative(root, path).split("\\").join("/");
}

export function readText(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/**
 * Write a file atomically: write a temp file beside it, then rename over the target,
 * so Obsidian or Sync never sees a half-written note.
 */
export function writeTextAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${process.pid}.${Date.now()}.stride-tmp`);
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, path);
}
