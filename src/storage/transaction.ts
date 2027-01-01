import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface VaultTx {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): void;
  append(path: string, entry: unknown): void;
}

const PENDING_NAME = ".pending";
const LOCK_NAME = ".lock";
const DESCRIPTOR_PREFIX = ".pending.desc-";
const WRITE_TEMP_PREFIX = ".pending.tmp-";
const DESCRIPTOR_VERSION = 1;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

interface WriteRecord {
  path: string;
  text: string;
}

interface AppendRecord {
  path: string;
  offset: number;
  baseSha256: string;
  payload: string;
  payloadSha256: string;
}

interface Descriptor {
  version: number;
  id: string;
  writes: WriteRecord[];
  appends: AppendRecord[];
}

interface StagedAppend {
  lines: string[];
  base: Buffer;
  baseText: string;
  baseSha256: string;
}

interface LockHandle {
  release(): Promise<void>;
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === code
  );
}

function sha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function joinSegments(root: string, segments: string[]): string {
  return path.join(root, ...segments);
}

function assertSafeRelative(rel: string): string[] {
  if (typeof rel !== "string" || rel.length === 0) {
    throw new Error("Invalid vault path: path must be a non-empty relative path");
  }
  if (rel.includes("\0")) {
    throw new Error("Invalid vault path: NUL byte is not allowed");
  }
  if (rel.includes("\\")) {
    throw new Error("Invalid vault path: backslashes are not allowed");
  }
  if (path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel)) {
    throw new Error("Invalid vault path: absolute paths are not allowed");
  }
  const segments = rel.split("/");
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment === "" || segment === "." || segment === "..") {
      throw new Error(`Invalid vault path: illegal path segment (${rel})`);
    }
    if (
      (index === 0 &&
        (segment === PENDING_NAME ||
          segment === LOCK_NAME ||
          segment.startsWith(DESCRIPTOR_PREFIX))) ||
      segment.startsWith(WRITE_TEMP_PREFIX)
    ) {
      throw new Error(`Invalid vault path: reserved internal name (${rel})`);
    }
  }
  return segments;
}

function assertNoSymlinks(root: string, segments: string[], rel: string): void {
  let current = root;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      if (isErrno(error, "ENOENT")) return;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`Invalid vault path: symlink is not allowed (${rel})`);
    }
    const last = index === segments.length - 1;
    if (!last && !stat.isDirectory()) {
      throw new Error(`Invalid vault path: parent is not a directory (${rel})`);
    }
    if (last && stat.isDirectory()) {
      throw new Error(`Invalid vault path: target is a directory (${rel})`);
    }
  }
}

function checkedPath(root: string, rel: string): { norm: string; segments: string[] } {
  const segments = assertSafeRelative(rel);
  const norm = segments.join("/");
  assertNoSymlinks(root, segments, norm);
  return { norm, segments };
}

function fsyncDirectory(dir: string): void {
  const fd = fs.openSync(dir, fs.constants.O_RDONLY);
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function writeBufferSync(
  fd: number,
  buffer: Buffer,
  bufferOffset: number,
  length: number,
  filePosition: number,
): void {
  let written = 0;
  while (written < length) {
    const count = fs.writeSync(
      fd,
      buffer,
      bufferOffset + written,
      length - written,
      filePosition + written,
    );
    if (count <= 0) {
      throw new Error("Vault write failed: no progress was made");
    }
    written += count;
  }
}

function readRangeSync(fd: number, position: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const count = fs.readSync(fd, buffer, read, length - read, position + read);
    if (count <= 0) {
      throw new Error("Vault corruption: log file ended before the recorded offset");
    }
    read += count;
  }
  return buffer;
}

function readFileNoFollow(file: string): Buffer {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error("Invalid vault path: target is not a regular file");
    }
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function unlinkIfExists(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch (error) {
    if (!isErrno(error, "ENOENT")) throw error;
  }
}

function ensureDirectories(root: string, segments: string[], rel: string): void {
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat: fs.Stats | null = null;
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      if (!isErrno(error, "ENOENT")) throw error;
    }
    if (stat === null) {
      try {
        fs.mkdirSync(current, { mode: 0o700 });
        fsyncDirectory(path.dirname(current));
      } catch (error) {
        if (!isErrno(error, "EEXIST")) throw error;
      }
      stat = fs.lstatSync(current);
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`Invalid vault path: symlink is not allowed (${rel})`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`Invalid vault path: parent is not a directory (${rel})`);
    }
  }
}

function assertValidJsonl(base: Buffer, rel: string): void {
  if (base.length === 0) return;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(base);
  } catch {
    throw new Error(`Vault corruption: log is not valid UTF-8 (${rel})`);
  }
  if (!text.endsWith("\n")) {
    throw new Error(`Vault corruption: log has an incomplete trailing line (${rel})`);
  }
  const lines = text.slice(0, -1).split("\n");
  for (const line of lines) {
    try {
      JSON.parse(line);
    } catch {
      throw new Error(`Vault corruption: log contains invalid JSONL (${rel})`);
    }
  }
}

function validateDescriptorPath(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Vault corruption: invalid ${field} path in pending descriptor`);
  }
  let segments: string[];
  try {
    segments = assertSafeRelative(value);
  } catch {
    throw new Error(`Vault corruption: unsafe ${field} path in pending descriptor`);
  }
  const norm = segments.join("/");
  if (norm !== value) {
    throw new Error(`Vault corruption: non-canonical ${field} path in pending descriptor`);
  }
  return norm;
}

function parseDescriptor(raw: string): Descriptor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Vault corruption: pending descriptor is not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Vault corruption: pending descriptor has an invalid shape");
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== DESCRIPTOR_VERSION) {
    throw new Error("Vault corruption: unsupported pending descriptor version");
  }
  if (typeof record.id !== "string" || !ID_PATTERN.test(record.id)) {
    throw new Error("Vault corruption: invalid pending descriptor id");
  }
  if (!Array.isArray(record.writes) || !Array.isArray(record.appends)) {
    throw new Error("Vault corruption: pending descriptor is missing changes");
  }

  const seen = new Set<string>();
  const writes: WriteRecord[] = [];
  for (const entry of record.writes) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error("Vault corruption: invalid write record");
    }
    const item = entry as Record<string, unknown>;
    const target = validateDescriptorPath(item.path, "write");
    if (typeof item.text !== "string") {
      throw new Error("Vault corruption: invalid write text");
    }
    if (seen.has(target)) {
      throw new Error("Vault corruption: duplicate path in pending descriptor");
    }
    seen.add(target);
    writes.push({ path: target, text: item.text });
  }

  const appends: AppendRecord[] = [];
  for (const entry of record.appends) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error("Vault corruption: invalid append record");
    }
    const item = entry as Record<string, unknown>;
    const target = validateDescriptorPath(item.path, "append");
    if (
      typeof item.offset !== "number" ||
      !Number.isSafeInteger(item.offset) ||
      item.offset < 0 ||
      typeof item.baseSha256 !== "string" ||
      !HASH_PATTERN.test(item.baseSha256) ||
      typeof item.payload !== "string" ||
      typeof item.payloadSha256 !== "string" ||
      !HASH_PATTERN.test(item.payloadSha256)
    ) {
      throw new Error("Vault corruption: invalid append metadata");
    }
    if (sha256(Buffer.from(item.payload, "utf8")) !== item.payloadSha256) {
      throw new Error("Vault corruption: append payload checksum mismatch");
    }
    if (seen.has(target)) {
      throw new Error("Vault corruption: duplicate path in pending descriptor");
    }
    seen.add(target);
    appends.push({
      path: target,
      offset: item.offset,
      baseSha256: item.baseSha256,
      payload: item.payload,
      payloadSha256: item.payloadSha256,
    });
  }

  return { version: DESCRIPTOR_VERSION, id: record.id, writes, appends };
}

function applyWrite(
  root: string,
  descriptorId: string,
  index: number,
  record: WriteRecord,
): void {
  const { norm, segments } = checkedPath(root, record.path);
  const parentSegments = segments.slice(0, -1);
  ensureDirectories(root, parentSegments, norm);
  assertNoSymlinks(root, segments, norm);

  const target = joinSegments(root, segments);
  const parent = path.dirname(target);
  const temp = path.join(parent, `${WRITE_TEMP_PREFIX}${descriptorId}-${index}`);

  unlinkIfExists(temp);
  const fd = fs.openSync(
    temp,
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
    0o600,
  );
  try {
    const buffer = Buffer.from(record.text, "utf8");
    writeBufferSync(fd, buffer, 0, buffer.length, 0);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  try {
    fs.renameSync(temp, target);
  } catch (error) {
    unlinkIfExists(temp);
    throw error;
  }
  fsyncDirectory(parent);
}

function planAppendOnFd(
  fd: number,
  record: AppendRecord,
  norm: string,
): { bytesToWrite: Buffer; writePosition: number } {
  const stat = fs.fstatSync(fd);
  if (!stat.isFile()) {
    throw new Error(`Invalid vault path: target is not a regular file (${norm})`);
  }
  const size = stat.size;
  if (size < record.offset) {
    throw new Error("Vault corruption: log is shorter than the recorded offset");
  }
  if (record.offset > 0) {
    const base = readRangeSync(fd, 0, record.offset);
    if (sha256(base) !== record.baseSha256) {
      throw new Error("Vault corruption: log history does not match the pending descriptor");
    }
  }
  const payload = Buffer.from(record.payload, "utf8");
  if (sha256(payload) !== record.payloadSha256) {
    throw new Error("Vault corruption: append payload checksum mismatch");
  }
  if (size === record.offset) {
    return { bytesToWrite: payload, writePosition: record.offset };
  }
  const tailLength = size - record.offset;
  if (tailLength > payload.length) {
    throw new Error("Vault corruption: log has unexpected trailing data");
  }
  const tail = readRangeSync(fd, record.offset, tailLength);
  if (!tail.equals(payload.subarray(0, tailLength))) {
    throw new Error("Vault corruption: partial log tail does not match the pending descriptor");
  }
  if (tailLength === payload.length) {
    return { bytesToWrite: Buffer.alloc(0), writePosition: size };
  }
  return {
    bytesToWrite: payload.subarray(tailLength),
    writePosition: record.offset + tailLength,
  };
}

function preflightAppend(root: string, record: AppendRecord): void {
  const { norm, segments } = checkedPath(root, record.path);
  const target = joinSegments(root, segments);
  let fd: number;
  try {
    fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      if (record.offset !== 0) {
        throw new Error("Vault corruption: log is shorter than the recorded offset");
      }
      return;
    }
    if (isErrno(error, "ELOOP")) {
      throw new Error(`Invalid vault path: symlink is not allowed (${norm})`);
    }
    throw error;
  }
  try {
    planAppendOnFd(fd, record, norm);
  } finally {
    fs.closeSync(fd);
  }
}

function preflightDescriptor(root: string, descriptor: Descriptor): void {
  for (const record of descriptor.writes) {
    checkedPath(root, record.path);
  }
  for (const record of descriptor.appends) {
    preflightAppend(root, record);
  }
}

function applyAppend(root: string, record: AppendRecord): void {
  const { norm, segments } = checkedPath(root, record.path);
  const parentSegments = segments.slice(0, -1);
  ensureDirectories(root, parentSegments, norm);
  assertNoSymlinks(root, segments, norm);

  const target = joinSegments(root, segments);
  const parent = path.dirname(target);

  let exists = true;
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) {
      throw new Error(`Invalid vault path: symlink is not allowed (${norm})`);
    }
    if (!stat.isFile()) {
      throw new Error(`Invalid vault path: target is not a regular file (${norm})`);
    }
  } catch (error) {
    if (isErrno(error, "ENOENT")) exists = false;
    else throw error;
  }

  let fd: number;
  try {
    fd = fs.openSync(
      target,
      fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW,
      0o600,
    );
  } catch (error) {
    if (isErrno(error, "ELOOP")) {
      throw new Error(`Invalid vault path: symlink is not allowed (${norm})`);
    }
    throw error;
  }

  try {
    const plan = planAppendOnFd(fd, record, norm);
    if (plan.bytesToWrite.length > 0) {
      writeBufferSync(
        fd,
        plan.bytesToWrite,
        0,
        plan.bytesToWrite.length,
        plan.writePosition,
      );
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  if (!exists) fsyncDirectory(parent);
  else fsyncDirectory(parent);
}

function cleanupRootTemps(root: string): void {
  let names: string[];
  try {
    names = fs.readdirSync(root);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return;
    throw error;
  }
  for (const name of names) {
    if (!name.startsWith(DESCRIPTOR_PREFIX) && !name.startsWith(WRITE_TEMP_PREFIX)) continue;
    const full = path.join(root, name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(full);
    } catch (error) {
      if (isErrno(error, "ENOENT")) continue;
      throw error;
    }
    if (stat.isFile() || stat.isSymbolicLink()) {
      unlinkIfExists(full);
    }
  }
}

function applyAndFinalize(root: string, descriptor: Descriptor, pendingPath: string): void {
  preflightDescriptor(root, descriptor);
  for (let index = 0; index < descriptor.writes.length; index += 1) {
    applyWrite(root, descriptor.id, index, descriptor.writes[index]);
  }
  for (const append of descriptor.appends) {
    applyAppend(root, append);
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(pendingPath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      throw new Error("Vault corruption: pending descriptor disappeared during recovery");
    }
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("Vault corruption: pending descriptor is not a regular file");
  }
  unlinkIfExists(pendingPath);
  fsyncDirectory(root);
  cleanupRootTemps(root);
}

function recoverPending(root: string): void {
  const pendingPath = path.join(root, PENDING_NAME);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(pendingPath);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      cleanupRootTemps(root);
      return;
    }
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error("Vault corruption: pending descriptor is not a regular file");
  }
  let raw: string;
  try {
    raw = readFileNoFollow(pendingPath).toString("utf8");
  } catch (error) {
    if (isErrno(error, "ELOOP")) {
      throw new Error("Vault corruption: pending descriptor is a symlink");
    }
    if (isErrno(error, "ENOENT")) {
      throw new Error("Vault corruption: pending descriptor disappeared during recovery");
    }
    throw error;
  }
  const descriptor = parseDescriptor(raw);
  applyAndFinalize(root, descriptor, pendingPath);
}

class VaultTransaction implements VaultTx {
  private readonly root: string;
  private readonly writes = new Map<string, string>();
  private readonly appends = new Map<string, StagedAppend>();

  constructor(root: string) {
    this.root = root;
  }

  async read(rel: string): Promise<string | null> {
    const { norm, segments } = checkedPath(this.root, rel);
    if (this.writes.has(norm)) {
      return this.writes.get(norm) as string;
    }
    const staged = this.appends.get(norm);
    if (staged) {
      return staged.baseText + staged.lines.join("");
    }
    const target = joinSegments(this.root, segments);
    let fd: number;
    try {
      fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    } catch (error) {
      if (isErrno(error, "ENOENT")) return null;
      if (isErrno(error, "ELOOP")) {
        throw new Error(`Invalid vault path: symlink is not allowed (${norm})`);
      }
      throw error;
    }
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile()) {
        throw new Error(`Invalid vault path: target is not a regular file (${norm})`);
      }
      return fs.readFileSync(fd, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  }

  write(rel: string, text: string): void {
    if (typeof text !== "string") {
      throw new TypeError("Vault write text must be a string");
    }
    const { norm } = checkedPath(this.root, rel);
    if (this.appends.has(norm)) {
      throw new Error("Cannot write a vault path that is appended in the same transaction");
    }
    this.writes.set(norm, text);
  }

  append(rel: string, entry: unknown): void {
    const { norm, segments } = checkedPath(this.root, rel);
    if (this.writes.has(norm)) {
      throw new Error("Cannot append to a vault path that is written in the same transaction");
    }
    let line: string;
    try {
      const json = JSON.stringify(entry);
      if (typeof json !== "string") {
        throw new Error("not serializable");
      }
      line = `${json}\n`;
    } catch {
      throw new Error("Vault append entry must be JSON-serializable");
    }

    let staged = this.appends.get(norm);
    if (!staged) {
      const target = joinSegments(this.root, segments);
      let base: Buffer;
      try {
        base = readFileNoFollow(target);
      } catch (error) {
        if (isErrno(error, "ENOENT")) {
          base = Buffer.alloc(0);
        } else if (isErrno(error, "ELOOP")) {
          throw new Error(`Invalid vault path: symlink is not allowed (${norm})`);
        } else {
          throw error;
        }
      }
      assertValidJsonl(base, norm);
      staged = {
        lines: [],
        base,
        baseText: base.toString("utf8"),
        baseSha256: sha256(base),
      };
      this.appends.set(norm, staged);
    }
    staged.lines.push(line);
  }

  private buildDescriptor(): Descriptor | null {
    if (this.writes.size === 0 && this.appends.size === 0) return null;
    const id = `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(8).toString("hex")}`;
    const writes: WriteRecord[] = [];
    for (const [target, text] of this.writes) {
      writes.push({ path: target, text });
    }
    const appends: AppendRecord[] = [];
    for (const [target, staged] of this.appends) {
      const payload = staged.lines.join("");
      appends.push({
        path: target,
        offset: staged.base.length,
        baseSha256: staged.baseSha256,
        payload,
        payloadSha256: sha256(Buffer.from(payload, "utf8")),
      });
    }
    return { version: DESCRIPTOR_VERSION, id, writes, appends };
  }

  async commit(): Promise<void> {
    const descriptor = this.buildDescriptor();
    if (!descriptor) return;

    const pendingPath = path.join(this.root, PENDING_NAME);
    try {
      fs.lstatSync(pendingPath);
      throw new Error("Vault corruption: pending descriptor already exists before commit");
    } catch (error) {
      if (!isErrno(error, "ENOENT")) throw error;
    }

    const descriptorTemp = path.join(this.root, `${DESCRIPTOR_PREFIX}${descriptor.id}`);
    let renamed = false;
    try {
      const data = Buffer.from(JSON.stringify(descriptor), "utf8");
      let fd: number;
      try {
        fd = fs.openSync(
          descriptorTemp,
          fs.constants.O_WRONLY |
            fs.constants.O_CREAT |
            fs.constants.O_EXCL |
            fs.constants.O_NOFOLLOW,
          0o600,
        );
      } catch (error) {
        throw error;
      }
      try {
        writeBufferSync(fd, data, 0, data.length, 0);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(descriptorTemp, pendingPath);
      renamed = true;
      fsyncDirectory(this.root);
      applyAndFinalize(this.root, descriptor, pendingPath);
    } catch (error) {
      if (!renamed) unlinkIfExists(descriptorTemp);
      throw error;
    }
  }
}

function acquireLock(root: string): Promise<LockHandle> {
  const lockPath = path.join(root, LOCK_NAME);
  let fd: number;
  try {
    fd = fs.openSync(
      lockPath,
      fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW,
      0o600,
    );
  } catch (error) {
    return Promise.reject(error);
  }

  // FD-only mode: the parent retains the shared open file description after flock exits.
  // Adding a shell command here would make flock interpret "3" as a relative filename.
  return new Promise<LockHandle>((resolve, reject) => {
    const child = spawn("flock", ["-x", "3"], {stdio:["ignore", "ignore", "ignore", fd]});
    child.once("error", reject);
    child.once("exit", code => {
      if (code !== 0) return reject(new Error("Cannot acquire vault lock."));
      resolve({ release: async () => fs.closeSync(fd) });
    });
  }).catch(error => {
    fs.closeSync(fd);
    throw error;
  });
}

export async function withVault<T>(
  root: string,
  fn: (tx: VaultTx) => Promise<T>,
): Promise<T> {
  if (typeof root !== "string" || root.length === 0) {
    throw new Error("Vault root must be a non-empty path");
  }
  if (typeof fn !== "function") {
    throw new TypeError("withVault requires a callback");
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const resolvedRoot = fs.realpathSync(root);
  const rootStat = fs.lstatSync(resolvedRoot);
  if (!rootStat.isDirectory()) {
    throw new Error("Vault root must be a directory");
  }

  const lock = await acquireLock(resolvedRoot);
  try {
    recoverPending(resolvedRoot);
    const tx = new VaultTransaction(resolvedRoot);
    const result = await fn(tx);
    await tx.commit();
    return result;
  } finally {
    await lock.release();
  }
}
