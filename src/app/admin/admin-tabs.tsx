"use client";

import {
  CloudDownloadOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  DatabaseFilled,
  FileTextOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  LayoutOutlined,
  SlidersOutlined,
  SyncOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import { Card } from "antd";
import { CacheManagementPanel } from "./cache-management-panel";
import { ConfigFilesPanel } from "./config-files-panel";
import { CloudSearchPanel } from "./cloud-search-panel";
import { DanmakuPanel } from "./danmaku-panel";
import { DataMigrationPanel } from "./data-migration-panel";
import { HomepageConfigPanel } from "./homepage-config-panel";
import { PerformanceMonitoringPanel } from "./performance-monitoring-panel";
import { SiteConfigPanel } from "./site-config-panel";
import { TimingManagementPanel } from "./timing-management-panel";
import { UserConfigPanel } from "./user-config-panel";
import { VideoSourcePanel } from "./video-source-panel";

type AdminTabKey =
  | "config-files"
  | "site-config"
  | "homepage"
  | "user-config"
  | "video-source"
  | "cloud-search"
  | "danmaku"
  | "timing-management"
  | "cache"
  | "migration"
  | "performance";

type AdminTab = {
  key: AdminTabKey;
  label: string;
  Icon: typeof FolderOpenOutlined;
};

type AdminTabGroup = {
  title: string;
  items: AdminTab[];
};

const adminTabGroups: AdminTabGroup[] = [
  {
    title: "站点与内容",
    items: [
      { key: "config-files", label: "配置文件", Icon: FolderOpenOutlined },
      { key: "site-config", label: "站点配置", Icon: SlidersOutlined },
      { key: "homepage", label: "首页模块", Icon: LayoutOutlined },
      { key: "user-config", label: "用户配置", Icon: TeamOutlined },
    ],
  },
  {
    title: "资源与播放",
    items: [
      { key: "video-source", label: "视频源配置", Icon: GlobalOutlined },
      { key: "cloud-search", label: "网盘搜索", Icon: CloudDownloadOutlined },
      { key: "danmaku", label: "弹幕配置", Icon: FileTextOutlined },
    ],
  },
  {
    title: "系统与运维",
    items: [
      {
        key: "timing-management",
        label: "定时管理",
        Icon: ClockCircleOutlined,
      },
      { key: "cache", label: "缓存管理", Icon: DatabaseFilled },
      { key: "migration", label: "数据迁移", Icon: SyncOutlined },
      { key: "performance", label: "性能监控", Icon: DashboardOutlined },
    ],
  },
];

const allAdminTabs = adminTabGroups.flatMap((group) => group.items);

function isAdminTabKey(value?: string): value is AdminTabKey {
  return (
    typeof value === "string" && allAdminTabs.some((tab) => tab.key === value)
  );
}

function renderActivePanel(activeTab: AdminTabKey) {
  switch (activeTab) {
    case "config-files":
      return <ConfigFilesPanel />;
    case "site-config":
      return <SiteConfigPanel />;
    case "homepage":
      return <HomepageConfigPanel />;
    case "user-config":
      return <UserConfigPanel />;
    case "video-source":
      return <VideoSourcePanel />;
    case "cloud-search":
      return <CloudSearchPanel />;
    case "danmaku":
      return <DanmakuPanel />;
    case "timing-management":
      return <TimingManagementPanel />;
    case "cache":
      return <CacheManagementPanel />;
    case "migration":
      return <DataMigrationPanel />;
    case "performance":
      return <PerformanceMonitoringPanel />;
  }
}

export function AdminTabs({ initialTab }: { initialTab?: string }) {
  const [activeTab, setActiveTab] = useState<AdminTabKey>(() =>
    isAdminTabKey(initialTab) ? initialTab : "config-files",
  );

  const selectTab = (key: AdminTabKey) => {
    setActiveTab(key);

    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `/admin?tab=${key}`);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* Mobile / Tablet horizontal tab bar */}
      <nav
        aria-label="管理后台导航"
        className="liquid-glass flex gap-1.5 overflow-x-auto rounded-2xl p-2 [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
      >
        {allAdminTabs.map((tab) => {
          const Icon = tab.Icon;
          const isActive = activeTab === tab.key;

          return (
            <button
              key={tab.key}
              type="button"
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-sm whitespace-nowrap transition-colors ${
                isActive
                  ? "bg-accent text-accent-foreground font-semibold shadow-sm"
                  : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground"
              }`}
              onClick={() => selectTab(tab.key)}
            >
              <Icon className="text-sm" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Desktop sticky grouped sidebar */}
      <Card
        className="liquid-glass hidden rounded-2xl lg:sticky lg:top-22 lg:block lg:self-start"
        styles={{ body: { padding: 12 } }}
      >
        <nav aria-label="管理后台分组导航" className="grid gap-3">
          {adminTabGroups.map((group) => (
            <div key={group.title} className="grid gap-1">
              <p className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {group.title}
              </p>
              {group.items.map((tab) => {
                const Icon = tab.Icon;
                const isActive = activeTab === tab.key;

                return (
                  <button
                    key={tab.key}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                      isActive
                        ? "bg-accent/12 font-semibold text-accent"
                        : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground"
                    }`}
                    onClick={() => selectTab(tab.key)}
                  >
                    <Icon className="text-base" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </Card>

      <div className="min-w-0">{renderActivePanel(activeTab)}</div>
    </div>
  );
}
