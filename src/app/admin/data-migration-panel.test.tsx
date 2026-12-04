// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAntdMock } from "@/test/antd-mock";
import { DataMigrationPanel } from "./data-migration-panel";

const toastState = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("antd", () => createAntdMock({ message: toastState }));

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("DataMigrationPanel", () => {
  beforeEach(() => {
    toastState.error.mockReset();
    toastState.success.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("exports backup through /api/admin/migration/export", async () => {
    const createObjectUrlMock = vi.fn(() => "blob:backup-url");
    const revokeObjectUrlMock = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: createObjectUrlMock,
      revokeObjectURL: revokeObjectUrlMock,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ app: "MixTV", version: 1, includes: ["管理配置"] }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<DataMigrationPanel />);
    });

    const forms = Array.from(host.querySelectorAll("form"));
    const exportForm = forms[0];
    const exportInput = exportForm?.querySelector(
      "input[type='password']",
    ) as HTMLInputElement | null;

    expect(exportForm).toBeDefined();
    expect(exportInput).not.toBeNull();

    await act(async () => {
      if (exportInput) {
        exportInput.value = "backup-secret";
        exportInput.dispatchEvent(new Event("input", { bubbles: true }));
        exportInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    await act(async () => {
      exportForm?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/migration/export",
      expect.objectContaining({
        body: JSON.stringify({ password: "backup-secret" }),
        method: "POST",
      }),
    );
    expect(clickSpy).toHaveBeenCalled();
    expect(toastState.success).toHaveBeenCalledWith("备份文件已导出");

    act(() => {
      root.unmount();
    });
  });

  it("rejects invalid JSON backup files and submits valid JSON to /api/admin/migration/import", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ importedAt: "2026-12-04T12:00:00.000Z" }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<DataMigrationPanel />);
    });

    const forms = Array.from(host.querySelectorAll("form"));
    const importForm = forms[1];
    const fileInput = importForm?.querySelector(
      "input[type='file']",
    ) as HTMLInputElement | null;
    const passwordInput = importForm?.querySelector(
      "input[type='password']",
    ) as HTMLInputElement | null;

    const badFile = new File(["not-json"], "bad.json", {
      type: "application/json",
    });

    await act(async () => {
      if (fileInput) {
        Object.defineProperty(fileInput, "files", {
          configurable: true,
          value: [badFile],
        });
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (passwordInput) {
        passwordInput.value = "import-secret";
        passwordInput.dispatchEvent(new Event("input", { bubbles: true }));
        passwordInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    await act(async () => {
      importForm?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    await flushPromises();

    expect(toastState.error).toHaveBeenCalledWith(
      "备份文件不是有效的 JSON 格式",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const validFile = new File(
      [JSON.stringify({ app: "MixTV", version: 1 })],
      "valid.json",
      { type: "application/json" },
    );

    await act(async () => {
      if (fileInput) {
        Object.defineProperty(fileInput, "files", {
          configurable: true,
          value: [validFile],
        });
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    await act(async () => {
      importForm?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/migration/import",
      expect.objectContaining({
        body: JSON.stringify({
          password: "import-secret",
          backup: { app: "MixTV", version: 1 },
        }),
        method: "POST",
      }),
    );
    expect(toastState.success).toHaveBeenCalledWith("数据备份已导入");

    act(() => {
      root.unmount();
    });
  });
});
