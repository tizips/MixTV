"use client";

import {
  AppstoreOutlined,
  BarChartOutlined,
  DatabaseFilled,
  DeleteFilled,
  DeleteOutlined,
  FileTextOutlined,
  HddOutlined,
  PlaySquareFilled,
  RedoOutlined,
  StarFilled,
  TableOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Divider, Modal, Tag } from "antd";

type CacheCategoryItem = {
  key: string;
  icon: string;
  title: string;
  description: string;
  items: number;
  sizeKb: number;
};

type CacheResponse = {
  categories: CacheCategoryItem[];
  updatedAt: string | null;
};

const iconMap: Record<string, typeof StarFilled> = {
  "star-half": StarFilled,
  "chat-square-text": FileTextOutlined,
  film: VideoCameraOutlined,
  "collection-play": PlaySquareFilled,
};

function getCategoryIcon(icon: string) {
  return iconMap[icon] ?? DatabaseFilled;
}

function formatSize(sizeKb: number) {
  if (sizeKb >= 1024) {
    return `${(sizeKb / 1024).toFixed(sizeKb % 1024 === 0 ? 0 : 1)} MB`;
  }

  return `${sizeKb} KB`;
}

function formatUpdatedAt(value: string | null) {
  if (!value) {
    return "尚未刷新";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "尚未刷新";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(date);
}

function normalizeCacheResponse(payload: unknown): CacheResponse {
  const raw =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const rawCategories = Array.isArray(raw.categories) ? raw.categories : [];
  const categories: CacheCategoryItem[] = [];

  for (const entry of rawCategories) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key : "";
    const title = typeof record.title === "string" ? record.title : "";

    if (!key || !title) {
      continue;
    }

    categories.push({
      key,
      icon: typeof record.icon === "string" ? record.icon : "",
      title,
      description:
        typeof record.description === "string" ? record.description : "",
      items:
        typeof record.items === "number" && Number.isFinite(record.items)
          ? Math.max(0, record.items)
          : 0,
      sizeKb:
        typeof record.sizeKb === "number" && Number.isFinite(record.sizeKb)
          ? Math.max(0, record.sizeKb)
          : 0,
    });
  }

  return {
    categories,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

async function readApiErrorMessage(response: Response, fallback: string) {
  try {
    const data = (await response.json()) as { message?: unknown };
    return typeof data.message === "string" && data.message.trim()
      ? data.message
      : fallback;
  } catch {
    return fallback;
  }
}

export function CacheManagementPanel() {
  const { message: msg } = App.useApp();
  const [cacheCategories, setCacheCategories] = useState<CacheCategoryItem[]>(
    [],
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("加载中");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [clearingKey, setClearingKey] = useState<string | null>(null);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);

  const applyCacheResponse = useCallback(
    (payload: unknown, nextStatus?: string) => {
      const data = normalizeCacheResponse(payload);
      setCacheCategories(data.categories);
      setUpdatedAt(data.updatedAt);

      if (nextStatus) {
        setStatusMessage(nextStatus);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadCacheData() {
      setIsLoading(true);

      try {
        const response = await fetch("/api/admin/cache", {
          headers: { Accept: "application/json" },
        });

        if (!response.ok) {
          throw new Error(
            await readApiErrorMessage(response, "缓存统计加载失败"),
          );
        }

        const payload = (await response.json()) as unknown;

        if (!cancelled) {
          applyCacheResponse(payload, "缓存统计已加载");
        }
      } catch (error) {
        if (!cancelled) {
          const message =
            error instanceof Error ? error.message : "缓存统计加载失败";
          setStatusMessage("加载失败");
          msg.error(message);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadCacheData();

    return () => {
      cancelled = true;
    };
  }, [applyCacheResponse, msg]);

  const cacheStats = useMemo(() => {
    const totalItems = cacheCategories.reduce(
      (total, category) => total + category.items,
      0,
    );
    const totalSizeKb = cacheCategories.reduce(
      (total, category) => total + category.sizeKb,
      0,
    );
    const activeTypes = cacheCategories.filter(
      (category) => category.items > 0,
    ).length;

    return {
      totalItems,
      totalSizeKb,
      totalSize: formatSize(totalSizeKb),
      activeTypes,
    };
  }, [cacheCategories]);

  const totalCategoryCount = cacheCategories.length;
  const activePercent =
    totalCategoryCount > 0
      ? Math.round((cacheStats.activeTypes / totalCategoryCount) * 100)
      : 0;
  const emptyTypes = totalCategoryCount - cacheStats.activeTypes;
  const emptyPercent =
    totalCategoryCount > 0
      ? Math.round((emptyTypes / totalCategoryCount) * 100)
      : 0;
  const maxCategorySize = Math.max(
    1,
    ...cacheCategories.map((category) => category.sizeKb),
  );
  const statItems = [
    {
      helper: "全部缓存分类的记录数量",
      icon: <AppstoreOutlined />,
      label: "缓存项",
      suffix: "项",
      progressClassName: "bg-accent",
      value: cacheStats.totalItems,
      width: cacheStats.totalItems > 0 ? 100 : 0,
    },
    {
      helper: "当前缓存估算磁盘占用",
      icon: <HddOutlined />,
      label: "存储空间",
      suffix: "",
      progressClassName: "bg-sky-500",
      value: cacheStats.totalSize,
      width: cacheStats.totalSizeKb > 0 ? 100 : 0,
    },
    {
      helper: "仍有数据的缓存分类",
      icon: <TableOutlined />,
      label: "活跃类型",
      suffix: "类",
      progressClassName: "bg-amber-500",
      value: cacheStats.activeTypes,
      width: activePercent,
    },
  ];

  const refreshStats = async () => {
    setIsRefreshing(true);

    try {
      const response = await fetch("/api/admin/cache/refresh", {
        headers: { Accept: "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, "缓存统计刷新失败"),
        );
      }

      applyCacheResponse(await response.json(), "缓存统计已刷新");
      msg.success("缓存统计已刷新");
    } catch (error) {
      msg.error(error instanceof Error ? error.message : "缓存统计刷新失败");
    } finally {
      setIsRefreshing(false);
    }
  };

  const clearCategory = async (category: CacheCategoryItem) => {
    setClearingKey(category.key);

    try {
      const response = await fetch("/api/admin/cache/clear", {
        body: JSON.stringify({ key: category.key }),
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, `清理 ${category.title} 失败`),
        );
      }

      applyCacheResponse(await response.json(), `已清空 ${category.title}`);
      msg.success(`已清空 ${category.title}`);
    } catch (error) {
      msg.error(
        error instanceof Error ? error.message : `清理 ${category.title} 失败`,
      );
    } finally {
      setClearingKey(null);
    }
  };

  const clearAllCaches = async () => {
    setIsClearingAll(true);

    try {
      const response = await fetch("/api/admin/cache/clear", {
        body: JSON.stringify({}),
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(
          await readApiErrorMessage(response, "清理全部缓存失败"),
        );
      }

      applyCacheResponse(await response.json(), "已清空全部缓存");
      setIsClearAllModalOpen(false);
      msg.success("已清空全部缓存");
    } catch (error) {
      msg.error(error instanceof Error ? error.message : "清理全部缓存失败");
    } finally {
      setIsClearingAll(false);
    }
  };

  return (
    <>
      <Card loading={isLoading}>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <DatabaseFilled className="text-xl text-accent" />
              <h2 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
                缓存管理
              </h2>
            </div>
            <p className="max-w-3xl text-sm leading-6 text-muted">
              查看缓存数据统计，按分类清理站点聚合数据，或一次性释放全部缓存占用。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Tag color={cacheStats.activeTypes > 0 ? "success" : "warning"}>
              {cacheStats.activeTypes > 0
                ? `活跃缓存 ${cacheStats.activeTypes} 类`
                : "暂无缓存"}
            </Tag>
            <Tag className="tabular-nums">更新：{formatUpdatedAt(updatedAt)}</Tag>
          </div>
        </div>

        <div
          className="mb-6 overflow-hidden rounded-xl border border-(--ant-color-border) bg-surface"
          aria-live="polite"
        >
          <div className="flex flex-col gap-4 border-b border-(--ant-color-border) px-4 py-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                <BarChartOutlined className="text-xl" />
              </span>
              <div>
                <p className="text-sm font-medium text-foreground">缓存统计</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  当前缓存分类、记录数量和存储占用概览。
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 md:justify-end">
              <Tag color="processing">{statusMessage}</Tag>
              <Button
                disabled={isRefreshing}
                loading={isRefreshing}
                size="small"
                onClick={() => void refreshStats()}
              >
                <RedoOutlined />
                刷新
              </Button>
            </div>
          </div>

          <div className="grid gap-0 lg:grid-cols-[minmax(15rem,0.95fr)_minmax(0,2fr)]">
            <div className="border-b border-(--ant-color-border) p-4 lg:border-b-0 lg:border-r">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase text-muted">
                    Cache total
                  </p>
                  <p className="mt-2 text-4xl font-semibold text-foreground tabular-nums">
                    {totalCategoryCount}
                  </p>
                  <p className="mt-2 text-sm text-muted">缓存分类总数</p>
                </div>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <DatabaseFilled className="text-lg" />
                </span>
              </div>

              <div
                className="mt-5 flex h-2 overflow-hidden rounded-full bg-surface-secondary"
                aria-label={`活跃缓存 ${activePercent}%，空缓存 ${emptyPercent}%`}
              >
                <div
                  className="bg-accent"
                  style={{ width: `${activePercent}%` }}
                />
                <div
                  className="bg-danger"
                  style={{ width: `${emptyPercent}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-accent" />
                  活跃 {activePercent}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-danger" />
                  空缓存 {emptyPercent}%
                </span>
              </div>
            </div>

            <div className="grid divide-y divide-(--ant-color-border) text-sm md:grid-cols-3 md:divide-x md:divide-y-0">
              {statItems.map((item) => (
                <div key={item.label} className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                      {item.icon}
                    </span>
                    <span className="text-xs font-medium text-muted tabular-nums">
                      {item.width}%
                    </span>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {item.label}
                      </p>
                      <p className="mt-1 text-xs text-muted">{item.helper}</p>
                    </div>
                    <span className="text-2xl font-semibold text-foreground tabular-nums">
                      {item.value}
                      {item.suffix ? (
                        <span className="ml-1 text-xs font-medium text-muted">
                          {item.suffix}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div
                    className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-secondary"
                    aria-label={`${item.label}占比 ${item.width}%`}
                  >
                    <div
                      className={`h-full rounded-full ${item.progressClassName}`}
                      style={{ width: `${item.width}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-col gap-4 pb-0 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <DatabaseFilled className="text-xl text-accent" />
              <p className="mb-0! text-sm font-medium text-foreground">
                缓存分类
              </p>
              <span className="text-sm text-muted">按数据来源清理缓存</span>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {cacheCategories.map((category) => {
              const Icon = getCategoryIcon(category.icon);
              const isEmpty = category.items === 0 && category.sizeKb === 0;
              const sizePercent = Math.round(
                (category.sizeKb / maxCategorySize) * 100,
              );
              const isClearingCurrent = clearingKey === category.key;

              return (
                <div
                  key={category.key}
                  className="overflow-hidden rounded-xl border border-(--ant-color-border) bg-surface"
                >
                  <div className="flex items-start justify-between gap-4 border-b border-(--ant-color-border) p-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                        <Icon className="text-lg" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="mb-0! text-sm font-medium text-foreground">
                            {category.title}
                          </p>
                          <Tag color={isEmpty ? "default" : "success"}>
                            {isEmpty ? "已清空" : "有缓存"}
                          </Tag>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted">
                          {category.description}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid divide-y divide-(--ant-color-border) text-sm sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                    <div className="p-4">
                      <p className="text-xs text-muted">缓存项</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground tabular-nums">
                        {category.items}
                      </p>
                    </div>
                    <div className="p-4">
                      <p className="text-xs text-muted">存储大小</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground tabular-nums">
                        {formatSize(category.sizeKb)}
                      </p>
                      <div
                        className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-secondary"
                        aria-label={`${category.title}存储占比 ${sizePercent}%`}
                      >
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${sizePercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-(--ant-color-border) p-4">
                    <Button
                      danger
                      disabled={isEmpty || isClearingAll || isClearingCurrent}
                      loading={isClearingCurrent}
                      size="small"
                      onClick={() => void clearCategory(category)}
                    >
                      <DeleteOutlined />
                      清理缓存
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <Divider className="my-0" />

          <div className="grid gap-4">
            <Alert
              className="rounded-lg"
              type="warning"
              title="清理所有缓存"
              description="注意：清理缓存后，相应的数据将需要重新从源服务器获取，可能会影响加载速度。"
            />
            <div className="flex justify-end">
              <Button
                danger
                disabled={isClearingAll || cacheStats.totalItems === 0}
                loading={isClearingAll}
                size="small"
                onClick={() => setIsClearAllModalOpen(true)}
              >
                <DeleteFilled />
                清理所有缓存
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Modal
        centered
        footer={null}
        open={isClearAllModalOpen}
        title="确认清理所有缓存"
        onCancel={() => setIsClearAllModalOpen(false)}
      >
        <p className="text-sm leading-6 text-muted">
          清理所有缓存后，豆瓣、弹幕、TMDB 及短剧等聚合数据将需要重新拉取，确定继续吗？
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            disabled={isClearingAll}
            onClick={() => setIsClearAllModalOpen(false)}
          >
            取消
          </Button>
          <Button
            danger
            loading={isClearingAll}
            type="primary"
            onClick={() => void clearAllCaches()}
          >
            确认清理
          </Button>
        </div>
      </Modal>
    </>
  );
}
