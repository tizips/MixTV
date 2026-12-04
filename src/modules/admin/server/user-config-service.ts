import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";
import {
  usernamePattern,
  usernamePatternMessage,
  userPasswordPattern,
  userPasswordPatternMessage,
} from "@/shared/user-credentials";
import { normalizeTimestamp } from "./admin-modules-store";

export class UserConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserConfigValidationError";
  }
}

export type UserRole = "owner" | "user";
export type UserStatus = "active" | "banned";

export interface UserItem {
  username: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string | null;
}

export interface UserCollection {
  users: UserItem[];
  updatedAt: string | null;
}

export type UserConfigStore = DbPort;

type StoredUserRecord = UserItem & {
  passwordHash?: string;
};

type UserPatch = {
  password?: string;
  role?: UserRole;
  status?: UserStatus;
};

interface UserRow {
  username: unknown;
  role: unknown;
  status: unknown;
  password_hash: unknown;
  created_at: unknown;
  updated_at: unknown;
}

const userRoles = new Set<UserRole>(["owner", "user"]);
const userStatuses = new Set<UserStatus>(["active", "banned"]);
const passwordHashAlgorithm = "pbkdf2-sha256";
const passwordHashIterations = 100_000;
const passwordSaltBytes = 16;
const passwordHashBits = 256;

export function createUserConfigStore(): UserConfigStore {
  return createDbAdapter();
}

function now() {
  return new Date().toISOString();
}

function asObject(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new UserConfigValidationError("Request body must be an object.");
  }

  return payload as Record<string, unknown>;
}

function readPatchObjects(payload: unknown): Record<string, unknown>[] {
  if (!Array.isArray(payload)) {
    return [asObject(payload)];
  }

  if (payload.length === 0) {
    throw new UserConfigValidationError("user patch is required.");
  }

  return payload.map(asObject);
}

function readString(payload: Record<string, unknown>, key: string): string;
function readString(payload: Record<string, unknown>, key: string, required: false): string | undefined;
function readString(payload: Record<string, unknown>, key: string, required = true) {
  const value = payload[key];

  if (typeof value !== "string") {
    if (!required) {
      return undefined;
    }

    throw new UserConfigValidationError(`${key} is required.`);
  }

  return value.trim();
}

function readConfiguredAdminUsername() {
  return process.env.USERNAME?.trim() ?? "";
}

function validateUsername(username: string) {
  if (!usernamePattern.test(username)) {
    throw new UserConfigValidationError(usernamePatternMessage);
  }
}

function validatePassword(password: string) {
  if (!userPasswordPattern.test(password)) {
    throw new UserConfigValidationError(userPasswordPatternMessage);
  }
}

function parseUserPatch(input: unknown): UserPatch {
  const patches = readPatchObjects(input);
  const patch: UserPatch = {};
  const allowedKeys = new Set(["password", "role", "status"]);

  for (const item of patches) {
    for (const key of Object.keys(item)) {
      if (!allowedKeys.has(key)) {
        throw new UserConfigValidationError("user patch key is invalid.");
      }
    }

    if ("role" in item) {
      if (!isOneOf(item.role, userRoles)) {
        throw new UserConfigValidationError("role is invalid.");
      }

      patch.role = item.role;
    }

    if ("status" in item) {
      if (!isOneOf(item.status, userStatuses)) {
        throw new UserConfigValidationError("status is invalid.");
      }

      patch.status = item.status;
    }

    if ("password" in item) {
      if (typeof item.password !== "string" || !item.password.trim()) {
        throw new UserConfigValidationError("password is required.");
      }

      patch.password = item.password.trim();
      validatePassword(patch.password);
    }
  }

  if (Object.keys(patch).length === 0) {
    throw new UserConfigValidationError("user patch is required.");
  }

  return patch;
}

function isOneOf<T extends string>(value: unknown, values: Set<T>): value is T {
  return typeof value === "string" && values.has(value as T);
}

function toBase64(bytes: Uint8Array<ArrayBuffer>) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

async function derivePasswordHash(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      hash: "SHA-256",
      iterations,
      name: "PBKDF2",
      salt,
    },
    key,
    passwordHashBits,
  );

  return new Uint8Array(bits);
}

function constantTimeEqual(left: Uint8Array<ArrayBuffer>, right: Uint8Array<ArrayBuffer>) {
  if (left.length !== right.length) {
    return false;
  }

  let difference = 0;

  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }

  return difference === 0;
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(passwordSaltBytes));
  const hash = await derivePasswordHash(password, salt, passwordHashIterations);

  return `${passwordHashAlgorithm}$${passwordHashIterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPasswordHash(password: string, storedHash: string) {
  const [algorithm, rawIterations, rawSalt, rawHash] = storedHash.split("$");
  const iterations = Number(rawIterations);

  if (algorithm !== passwordHashAlgorithm || !Number.isSafeInteger(iterations) || iterations <= 0 || !rawSalt || !rawHash) {
    return false;
  }

  try {
    const salt = fromBase64(rawSalt);
    const expectedHash = fromBase64(rawHash);
    const actualHash = await derivePasswordHash(password, salt, iterations);

    return constantTimeEqual(actualHash, expectedHash);
  } catch {
    return false;
  }
}

function toPublicUser(user: StoredUserRecord): UserItem {
  return {
    createdAt: user.createdAt,
    role: user.role,
    status: user.status,
    updatedAt: user.updatedAt,
    username: user.username,
  };
}

function mapUserRow(row: UserRow): StoredUserRecord | null {
  const username = typeof row.username === "string" ? row.username : "";
  const createdAt = normalizeTimestamp(row.created_at);

  if (
    !username ||
    !isOneOf(row.role, userRoles) ||
    !isOneOf(row.status, userStatuses) ||
    !createdAt
  ) {
    return null;
  }

  return {
    createdAt,
    role: row.role,
    status: row.status,
    updatedAt: normalizeTimestamp(row.updated_at),
    username,
    ...(typeof row.password_hash === "string" ? { passwordHash: row.password_hash } : {}),
  };
}

function getUsersUpdatedAt(users: UserItem[]) {
  return users.reduce<string | null>((latest, user) => {
    const timestamp = user.updatedAt ?? user.createdAt;
    return latest === null || timestamp > latest ? timestamp : latest;
  }, null);
}

async function readStoredUsers(store: UserConfigStore): Promise<StoredUserRecord[]> {
  const result = await store.query<UserRow>(
    "SELECT username, role, status, password_hash, created_at, updated_at FROM users ORDER BY created_at ASC, username ASC",
  );

  return result.rows
    .map(mapUserRow)
    .filter((user): user is StoredUserRecord => user !== null)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.username.localeCompare(right.username));
}

async function saveUserRecord(user: StoredUserRecord, store: UserConfigStore) {
  await store.query(
    `INSERT INTO users (username, role, status, password_hash, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (username) DO UPDATE SET
       role = EXCLUDED.role,
       status = EXCLUDED.status,
       password_hash = COALESCE(EXCLUDED.password_hash, users.password_hash),
       updated_at = EXCLUDED.updated_at`,
    [
      user.username,
      user.role,
      user.status,
      user.passwordHash ?? null,
      user.createdAt,
      user.updatedAt,
    ],
  );
}

function toUserCollection(users: StoredUserRecord[]): UserCollection {
  return {
    updatedAt: getUsersUpdatedAt(users),
    users: users.map(toPublicUser),
  };
}

async function getCurrentUsers(store: UserConfigStore): Promise<StoredUserRecord[]> {
  return readStoredUsers(store);
}

export async function getUsers(store: UserConfigStore = createUserConfigStore()): Promise<UserCollection> {
  const users = await readStoredUsers(store);
  return toUserCollection(users);
}

export async function createUser(input: unknown, store: UserConfigStore = createUserConfigStore()): Promise<UserItem> {
  const payload = asObject(input);
  const username = readString(payload, "username");
  const password = readString(payload, "password");
  const role = payload.role;
  const status = payload.status;

  if (!password) {
    throw new UserConfigValidationError("password is required.");
  }
  validateUsername(username);
  validatePassword(password);
  if (!isOneOf(role, userRoles)) {
    throw new UserConfigValidationError("role is invalid.");
  }
  if (!isOneOf(status, userStatuses)) {
    throw new UserConfigValidationError("status is invalid.");
  }
  if (username === readConfiguredAdminUsername()) {
    throw new UserConfigValidationError("username conflicts with the configured admin user.");
  }

  const current = await getUsers(store);
  if (current.users.some((user) => user.username === username)) {
    throw new UserConfigValidationError("username already exists.");
  }

  const createdAt = now();
  const user: StoredUserRecord = {
    username,
    passwordHash: await hashPassword(password),
    role,
    status,
    createdAt,
    updatedAt: null,
  };
  await saveUserRecord(user, store);
  return toPublicUser(user);
}

export async function updateUser(
  username: string,
  input: unknown,
  store: UserConfigStore = createUserConfigStore(),
): Promise<UserCollection> {
  const patch = parseUserPatch(input);
  const current = await getCurrentUsers(store);
  const user = current.find((item) => item.username === username);

  if (!user) {
    throw new UserConfigValidationError("user not found.");
  }

  const updated: StoredUserRecord = {
    ...user,
    ...(patch.role ? { role: patch.role } : {}),
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.password ? { passwordHash: await hashPassword(patch.password) } : {}),
    updatedAt: now(),
  };
  await saveUserRecord(updated, store);

  const users = current.map((item) => (item.username === username ? updated : item));
  return toUserCollection(users);
}

export async function updateUserPassword(
  username: string,
  input: unknown,
  store: UserConfigStore = createUserConfigStore(),
): Promise<UserCollection> {
  const payload = asObject(input);
  return updateUser(username, [{ password: readString(payload, "password") }], store);
}

export async function verifyUserPassword(
  username: string,
  password: string,
  store: UserConfigStore = createUserConfigStore(),
): Promise<boolean> {
  const current = await getCurrentUsers(store);
  const user = current.find((item) => item.username === username);

  if (!user?.passwordHash) {
    return false;
  }

  return verifyPasswordHash(password, user.passwordHash);
}

export async function deleteUser(
  username: string,
  store: UserConfigStore = createUserConfigStore(),
): Promise<UserCollection> {
  const current = await getCurrentUsers(store);

  if (!current.some((user) => user.username === username)) {
    throw new UserConfigValidationError("user not found.");
  }

  await store.query("DELETE FROM users WHERE username = $1", [username]);

  const users = current.filter((user) => user.username !== username);
  return toUserCollection(users);
}
