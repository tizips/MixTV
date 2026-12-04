import { describe, expect, it, vi } from "vitest";
import { createFakePgDb } from "../../helpers/fake-pg-db";

const createDbAdapterMock = vi.hoisted(() => vi.fn(() => createFakePgDb()));

vi.mock("@/infrastructure/db/db-adapter", () => ({
  createDbAdapter: createDbAdapterMock,
}));

import {
  createUser,
  createUserConfigStore,
  deleteUser,
  getUsers,
  updateUser,
  updateUserPassword,
  verifyUserPassword,
} from "@/modules/admin/server/user-config-service";

describe("user config service", () => {
  it("creates the user config store via db adapter", () => {
    createUserConfigStore();

    expect(createDbAdapterMock).toHaveBeenCalledTimes(1);
  });

  it("returns an empty collection when the users table is empty", async () => {
    const store = createFakePgDb();

    await expect(getUsers(store)).resolves.toEqual({
      updatedAt: null,
      users: [],
    });
  });

  it("reads users from the users table", async () => {
    const user = {
      username: "charlie",
      role: "user",
      status: "active",
      createdAt: "2026-05-14T01:00:00.000Z",
      updatedAt: null,
    };
    const store = createFakePgDb({
      users: [
        {
          username: user.username,
          role: user.role,
          status: user.status,
          password_hash: null,
          created_at: user.createdAt,
          updated_at: user.updatedAt,
        },
      ],
    });

    await expect(getUsers(store)).resolves.toEqual({
      updatedAt: user.createdAt,
      users: [user],
    });
  });

  it("creates, updates, and deletes users in PostgreSQL", async () => {
    const store = createFakePgDb();
    const created = await createUser(
      {
        password: "Secret@123",
        role: "user",
        status: "active",
        username: " dave ",
      },
      store,
    );

    expect(created.username).toBe("dave");
    expect(created).not.toHaveProperty("id");
    expect(created).not.toHaveProperty("passwordHash");
    expect(store.state.users[0]?.password_hash).toEqual(expect.stringContaining("pbkdf2-sha256$"));
    expect(String(store.state.users[0]?.password_hash)).not.toContain("Secret@123");

    const updated = await updateUser(created.username, [{ role: "owner" }], store);
    expect(updated.users.find((user) => user.username === created.username)?.role).toBe("owner");

    const deleted = await deleteUser(created.username, store);
    expect(deleted.users.some((user) => user.username === created.username)).toBe(false);
    await expect(getUsers(store)).resolves.toEqual(deleted);
  });

  it("updates only keys supplied in user patch arrays", async () => {
    const store = createFakePgDb();
    await createUser(
      {
        password: "Oldsecret#1",
        role: "user",
        status: "active",
        username: "grace",
      },
      store,
    );

    const updated = await updateUser(
      "grace",
      [{ status: "banned" }, { role: "owner" }, { password: "Newsecret#1" }],
      store,
    );
    const user = updated.users.find((item) => item.username === "grace");

    expect(user).toMatchObject({
      role: "owner",
      status: "banned",
      username: "grace",
    });
    await expect(verifyUserPassword("grace", "Newsecret#1", store)).resolves.toBe(true);
    await expect(updateUser("grace", [{ unknown: true }], store)).rejects.toThrow("user patch key is invalid.");
  });

  it("rejects creating a user that conflicts with the env admin username", async () => {
    const originalUsername = process.env.USERNAME;
    process.env.USERNAME = "admin";

    try {
      await expect(
        createUser(
          {
            password: "Secret@123",
            role: "user",
            status: "active",
            username: " admin ",
          },
          createFakePgDb(),
        ),
      ).rejects.toThrow("username conflicts with the configured admin user.");
    } finally {
      process.env.USERNAME = originalUsername;
    }
  });

  it("updates a user's password without exposing it in the response", async () => {
    const store = createFakePgDb();
    await createUser(
      {
        password: "Oldsecret@1",
        role: "user",
        status: "active",
        username: "erin",
      },
      store,
    );

    const updated = await updateUserPassword("erin", { password: "Newsecret@1" }, store);

    const updatedUser = updated.users.find((user) => user.username === "erin");

    expect(updatedUser).toBeDefined();
    expect(updatedUser).not.toHaveProperty("password");
    expect(updatedUser?.updatedAt).toEqual(expect.any(String));
    await expect(verifyUserPassword("erin", "Newsecret@1", store)).resolves.toBe(true);
  });

  it("verifies stored password hashes without requiring plaintext storage", async () => {
    const store = createFakePgDb();
    await createUser(
      {
        password: "Correct.1",
        role: "user",
        status: "active",
        username: "frank",
      },
      store,
    );

    await expect(verifyUserPassword("frank", "Correct.1", store)).resolves.toBe(true);
    await expect(verifyUserPassword("frank", "Wrong1", store)).resolves.toBe(false);
  });

  it("rejects usernames and passwords outside the credential format rules", async () => {
    const store = createFakePgDb();

    await expect(
      createUser(
        {
          password: "Secret@123",
          role: "user",
          status: "active",
          username: "Grace",
        },
        store,
      ),
    ).rejects.toThrow("用户名需为 4-20 位小写字母或数字。");

    await expect(
      createUser(
        {
          password: "secret-pass",
          role: "user",
          status: "active",
          username: "grace",
        },
        store,
      ),
    ).rejects.toThrow("密码需为 6-20 位大小写字母、数字或特殊字符 @ # . %。");
  });
});
