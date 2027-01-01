import { AuthoringError, type SpecIssue, type ValidationResult } from "./types";

export function issue(path: string, message: string, hint: string): SpecIssue {
  return { path, message, hint };
}

export function resultOf(issues: SpecIssue[]): ValidationResult {
  return { ok: issues.length === 0, issues };
}

export function throwIfInvalid(issues: SpecIssue[], fallback = "The story package is invalid."): void {
  if (issues.length === 0) return;
  const first = issues[0];
  throw new AuthoringError(`${fallback} ${first.path}: ${first.message}`, issues);
}

export function formatIssues(issues: SpecIssue[]): string {
  if (issues.length === 0) return "The story package is valid.";
  return issues
    .map((item, index) => `${index + 1}. ${item.path}: ${item.message}\n   Fix: ${item.hint}`)
    .join("\n");
}
