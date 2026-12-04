"use client";

import {
  CheckOutlined,
  DesktopOutlined,
  MoonFilled,
  SunFilled,
} from "@ant-design/icons";
import type { MenuProps } from "antd";
import { Button, Dropdown } from "antd";
import { useEffect, useState } from "react";
import { useTheme } from "@/components/theme-provider";

type ThemeMode = "system" | "light" | "dark";

const themeModes: ThemeMode[] = ["system", "light", "dark"];

const modeConfig: Record<
  ThemeMode,
  { Icon: typeof DesktopOutlined; label: string }
> = {
  system: { Icon: DesktopOutlined, label: "自动" },
  light: { Icon: SunFilled, label: "日间" },
  dark: { Icon: MoonFilled, label: "黑夜" },
};

function getThemeMode(theme?: string): ThemeMode {
  return theme === "light" || theme === "dark" || theme === "system"
    ? theme
    : "system";
}

export function ThemeToggle() {
  const { setTheme, theme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setMounted(true);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, []);

  const mode = getThemeMode(theme);
  const config = modeConfig[mode];
  const CurrentIcon = config.Icon;

  if (!mounted) {
    return (
      <Button
        aria-label="主题切换初始化中"
        className="liquid-glass-subtle"
        disabled
        shape="circle"
        type="text"
        icon={<DesktopOutlined />}
      />
    );
  }

  const items: MenuProps["items"] = themeModes.map((option) => {
    const optionConfig = modeConfig[option];
    const OptionIcon = optionConfig.Icon;
    const isActive = option === mode;

    return {
      key: option,
      label: (
        <span className="flex w-full items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2.5">
            <OptionIcon className="text-sm" />
            <span>{optionConfig.label}</span>
          </span>
          {isActive ? <CheckOutlined className="text-xs text-accent" /> : null}
        </span>
      ),
    };
  });

  return (
    <Dropdown
      open={open}
      placement="bottomRight"
      trigger={["click"]}
      popupRender={(menu) => (
        <div className="liquid-glass-elevated min-w-36 overflow-hidden rounded-2xl p-1">
          {menu}
        </div>
      )}
      menu={{
        items,
        selectedKeys: [mode],
        onClick: ({ key }) => {
          setTheme(getThemeMode(key));
          setOpen(false);
        },
        style: { boxShadow: "none", background: "transparent", border: "none" },
      }}
      onOpenChange={setOpen}
    >
      <Button
        aria-label={`切换主题，当前${config.label}`}
        className="liquid-glass-subtle liquid-glass-interactive"
        shape="circle"
        type="text"
        icon={<CurrentIcon />}
      />
    </Dropdown>
  );
}
