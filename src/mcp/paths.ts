import { isAbsolute, relative, resolve } from "node:path";
import { AuthoringError } from "@/authoring/types";

export function resolveMcpPathRoot(explicit?: string): string {
  return resolve(explicit?.trim() || process.env.MYTHE2_MCP_PATH_ROOT?.trim() || process.cwd());
}

export function resolveInsideRoot(root: string, candidate: string, label: string): string {
  if (typeof candidate !== "string" || !candidate.trim()) {
    throw new AuthoringError(`Missing ${label}.`, [
      { path: label, message: `${label} is empty.`, hint: `Pass a path inside ${root}.` },
    ]);
  }
  const resolvedRoot = resolve(root);
  const resolved = isAbsolute(candidate) ? resolve(candidate) : resolve(resolvedRoot, candidate);
  const rel = relative(resolvedRoot, resolved);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new AuthoringError(`${label} is outside the allowed directory.`, [
      {
        path: label,
        message: `${label} must stay inside ${resolvedRoot}.`,
        hint: "Use a relative path under MYTHE2_MCP_PATH_ROOT, or set that variable to the directory agents may read and write.",
      },
    ]);
  }
  return resolved;
}
