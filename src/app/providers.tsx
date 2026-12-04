"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
import { App, ConfigProvider, theme as antdTheme } from "antd";
import { StyleProvider } from "@ant-design/cssinjs";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { PageActivityTracker } from "@/modules/stats/ui/page-activity-tracker";

function isBenignViewTransitionRejection(reason: unknown) {
  if (!reason || typeof reason !== "object") {
    return false;
  }

  const error = reason as { message?: unknown; name?: unknown };
  const message = typeof error.message === "string" ? error.message : "";

  return (
    error.name === "AbortError" ||
    (error.name === "InvalidStateError" &&
      (message === "Transition was aborted because of invalid state" ||
        message ===
          "View transition was skipped because document visibility state is hidden." ||
        message ===
          "Skipping view transition because document visibility state has become hidden." ||
        message === "Skipping view transition because viewport size changed."))
  );
}

function consumeViewTransitionPromise(promise: Promise<unknown> | undefined) {
  void promise?.catch((reason: unknown) => {
    if (!isBenignViewTransitionRejection(reason)) {
      console.error(reason);
    }
  });
}

function useHandledViewTransitions() {
  useEffect(() => {
    if (
      !("startViewTransition" in document) ||
      typeof document.startViewTransition !== "function"
    ) {
      return;
    }

    const originalDescriptor = Object.getOwnPropertyDescriptor(
      document,
      "startViewTransition",
    );
    const originalStartViewTransition =
      document.startViewTransition.bind(document);
    const patchedStartViewTransition: typeof document.startViewTransition = (
      callback,
    ) => {
      const transition = originalStartViewTransition(callback);
      consumeViewTransitionPromise(transition.ready);
      consumeViewTransitionPromise(transition.updateCallbackDone);
      consumeViewTransitionPromise(transition.finished);
      return transition;
    };

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: patchedStartViewTransition,
    });

    return () => {
      if (document.startViewTransition === patchedStartViewTransition) {
        if (originalDescriptor) {
          Object.defineProperty(
            document,
            "startViewTransition",
            originalDescriptor,
          );
        } else {
          Object.defineProperty(document, "startViewTransition", {
            configurable: true,
            value: originalStartViewTransition,
          });
        }
      }
    };
  }, []);
}

function AntdThemeBridge({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <StyleProvider layer>
      <ConfigProvider
        theme={{
          algorithm: isDark
            ? antdTheme.darkAlgorithm
            : antdTheme.defaultAlgorithm,
          hashed: false,
          token: {
            colorPrimary: isDark ? "#e5484d" : "#d6363c",
            colorTextLightSolid: "#ffffff",
            borderRadius: 12,
            borderRadiusLG: 18,
            borderRadiusSM: 10,
            colorBgContainer: isDark
              ? "rgba(22, 24, 31, 0.84)"
              : "rgba(255, 255, 255, 0.86)",
            colorBgElevated: isDark
              ? "rgba(26, 29, 38, 0.92)"
              : "rgba(255, 255, 255, 0.94)",
            colorBorder: isDark
              ? "rgba(255, 255, 255, 0.1)"
              : "rgba(17, 19, 24, 0.1)",
            colorBorderSecondary: isDark
              ? "rgba(255, 255, 255, 0.07)"
              : "rgba(17, 19, 24, 0.06)",
            colorSplit: isDark
              ? "rgba(255, 255, 255, 0.08)"
              : "rgba(17, 19, 24, 0.07)",
            colorFillAlter: isDark
              ? "rgba(32, 36, 46, 0.6)"
              : "rgba(242, 243, 246, 0.72)",
          },
          components: {
            Button: {
              primaryColor: "#ffffff",
            },
            Card: {
              colorBgContainer: "transparent",
            },
            Modal: {
              contentBg: isDark
                ? "rgba(26, 29, 38, 0.92)"
                : "rgba(255, 255, 255, 0.94)",
              headerBg: "transparent",
            },
            Drawer: {
              colorBgElevated: isDark
                ? "rgba(26, 29, 38, 0.92)"
                : "rgba(255, 255, 255, 0.94)",
            },
            Select: {
              colorBgContainer: isDark
                ? "rgba(28, 31, 40, 0.82)"
                : "rgba(242, 243, 246, 0.84)",
              colorBgElevated: isDark
                ? "rgba(26, 29, 38, 0.95)"
                : "rgba(255, 255, 255, 0.96)",
            },
            Input: {
              colorBgContainer: isDark
                ? "rgba(28, 31, 40, 0.82)"
                : "rgba(242, 243, 246, 0.84)",
            },
            Table: {
              colorBgContainer: "transparent",
              headerBg: isDark
                ? "rgba(32, 36, 46, 0.68)"
                : "rgba(242, 243, 246, 0.84)",
            },
          },
        }}
        modal={{
          centered: true,
        }}
      >
        <App>
          <PageActivityTracker />
          {children}
        </App>
      </ConfigProvider>
    </StyleProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  useHandledViewTransitions();

  return (
    <>
      <ThemeProvider
        defaultTheme="system"
        disableTransitionOnChange
        storageKey="mixtv-theme-mode"
      >
        <AntdThemeBridge>{children}</AntdThemeBridge>
      </ThemeProvider>
    </>
  );
}
