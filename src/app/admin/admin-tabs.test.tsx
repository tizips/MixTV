// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAntdMock } from "@/test/antd-mock";
import { AdminTabs } from "./admin-tabs";

vi.mock("antd", () => createAntdMock());

vi.mock("./config-files-panel", () => ({
  ConfigFilesPanel: () => <div data-testid="panel-config-files">config-files</div>,
}));
vi.mock("./site-config-panel", () => ({
  SiteConfigPanel: () => <div data-testid="panel-site-config">site-config</div>,
}));
vi.mock("./homepage-config-panel", () => ({
  HomepageConfigPanel: () => <div data-testid="panel-homepage">homepage</div>,
}));
vi.mock("./user-config-panel", () => ({
  UserConfigPanel: () => <div data-testid="panel-user-config">user-config</div>,
}));
vi.mock("./video-source-panel", () => ({
  VideoSourcePanel: () => <div data-testid="panel-video-source">video-source</div>,
}));
vi.mock("./cloud-search-panel", () => ({
  CloudSearchPanel: () => <div data-testid="panel-cloud-search">cloud-search</div>,
}));
vi.mock("./danmaku-panel", () => ({
  DanmakuPanel: () => <div data-testid="panel-danmaku">danmaku</div>,
}));
vi.mock("./timing-management-panel", () => ({
  TimingManagementPanel: () => (
    <div data-testid="panel-timing-management">timing-management</div>
  ),
}));
vi.mock("./cache-management-panel", () => ({
  CacheManagementPanel: () => <div data-testid="panel-cache">cache</div>,
}));
vi.mock("./data-migration-panel", () => ({
  DataMigrationPanel: () => <div data-testid="panel-migration">migration</div>,
}));
vi.mock("./performance-monitoring-panel", () => ({
  PerformanceMonitoringPanel: () => (
    <div data-testid="panel-performance">performance</div>
  ),
}));

describe("AdminTabs", () => {
  let replaceStateSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    replaceStateSpy = vi
      .spyOn(window.history, "replaceState")
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    replaceStateSpy.mockRestore();
    document.body.innerHTML = "";
  });

  it("renders grouped navigation sections and respects initialTab", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<AdminTabs initialTab="danmaku" />);
    });

    expect(host.textContent).toContain("站点与内容");
    expect(host.textContent).toContain("资源与播放");
    expect(host.textContent).toContain("系统与运维");
    expect(host.querySelector('[data-testid="panel-danmaku"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("switches panels and updates URL query param via history.replaceState", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<AdminTabs />);
    });

    expect(
      host.querySelector('[data-testid="panel-config-files"]'),
    ).not.toBeNull();

    const cacheButtons = Array.from(host.querySelectorAll("button")).filter(
      (btn) => btn.textContent?.includes("缓存管理"),
    );

    expect(cacheButtons.length).toBeGreaterThan(0);

    act(() => {
      cacheButtons[0]?.click();
    });

    expect(host.querySelector('[data-testid="panel-cache"]')).not.toBeNull();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/admin?tab=cache");

    act(() => {
      root.unmount();
    });
  });
});
