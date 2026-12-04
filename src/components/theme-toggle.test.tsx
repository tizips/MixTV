// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeToggle } from "./theme-toggle";

const themeState = vi.hoisted(() => ({
  setTheme: vi.fn(),
  theme: "system" as string | undefined,
}));

vi.mock("@/components/theme-provider", () => ({
  useTheme: () => ({
    setTheme: themeState.setTheme,
    theme: themeState.theme,
  }),
}));

beforeEach(() => {
  themeState.theme = "system";
  themeState.setTheme.mockImplementation((theme: string) => {
    themeState.theme = theme;
  });
});

async function renderClient() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  act(() => {
    root.render(<ThemeToggle />);
  });

  await act(async () => {
    await new Promise((resolve) => {
      window.setTimeout(resolve, 0);
    });
  });

  const button = host.querySelector("button");
  if (!button) {
    throw new Error("Theme toggle button was not rendered");
  }

  return { button, root };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("ThemeToggle", () => {
  it("renders a stable server placeholder", () => {
    const html = renderToStaticMarkup(<ThemeToggle />);

    expect(html).toContain("主题切换初始化中");
    expect(html).toContain('data-icon="desktop"');
  });

  it("opens a three-option dropdown and switches between auto, light, and dark", async () => {
    const { button, root } = await renderClient();

    await act(async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });

    const findOption = (label: string) =>
      Array.from(document.body.querySelectorAll(".ant-dropdown-menu-item")).find(
        (el) => el.textContent?.includes(label),
      ) as HTMLElement | undefined;

    const autoItem = findOption("自动");
    const lightItem = findOption("日间");
    const darkItem = findOption("黑夜");

    expect(autoItem).toBeDefined();
    expect(lightItem).toBeDefined();
    expect(darkItem).toBeDefined();

    await act(async () => {
      lightItem?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });
    expect(themeState.setTheme).toHaveBeenLastCalledWith("light");

    await act(async () => {
      root.render(<ThemeToggle />);
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });

    await act(async () => {
      findOption("黑夜")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });
    expect(themeState.setTheme).toHaveBeenLastCalledWith("dark");

    await act(async () => {
      root.render(<ThemeToggle />);
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });

    await act(async () => {
      findOption("自动")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    });
    expect(themeState.setTheme).toHaveBeenLastCalledWith("system");

    act(() => {
      root.unmount();
    });
  });

  it("renders the current dark preference", () => {
    themeState.theme = "dark";

    return renderClient().then(({ button, root }) => {
      expect(button.getAttribute("aria-label")).toContain("当前黑夜");
      expect(button.innerHTML).toContain('data-icon="moon"');

      act(() => {
        root.unmount();
      });
    });
  });
});
