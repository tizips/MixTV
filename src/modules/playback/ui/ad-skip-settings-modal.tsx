"use client";

import {
  DeleteOutlined,
  FastForwardOutlined,
  PlusOutlined,
  ScissorOutlined,
} from "@ant-design/icons";
import {
  Button,
  Divider,
  Form,
  Input,
  Modal,
  Segmented,
  Space,
  Switch,
  Tag,
} from "antd";
import { useEffect, useState } from "react";
import {
  type AdSkipMode,
  type AdSkipRange,
  type AdSkipScope,
  type AdSkipSegment,
  type DetectedIntroOutro,
  type SeriesAdSkipConfig,
  type SourceAdSkipRule,
  formatAdTime,
  parseAdTime,
} from "../domain/playback-ad-skip";

interface AdSkipSettingsModalProps {
  open: boolean;
  onClose: () => void;
  sourceKey: string;
  sourceName: string;
  seriesTitle: string;
  seriesKey: string;
  rule: SourceAdSkipRule;
  seriesConfig: SeriesAdSkipConfig;
  detectedSegments: AdSkipSegment[];
  detectedIntroOutro: DetectedIntroOutro;
  getCurrentTime: () => number;
  getDuration: () => number;
  onRuleChange: (nextRule: SourceAdSkipRule) => void;
  onSeriesConfigChange: (nextConfig: SeriesAdSkipConfig) => void;
  onJumpToTime: (seconds: number) => void;
}

interface AddCustomRangeFormValues {
  startText: string;
  endText: string;
  label?: string;
}

interface IntroOutroFormValues {
  introText?: string;
  outroText?: string;
}

type SeriesSkipModeValue = AdSkipMode | "inherit";
type SeriesAutoDetectValue = "inherit" | "on" | "off";

export function AdSkipSettingsModal({
  open,
  onClose,
  sourceKey,
  sourceName,
  seriesTitle,
  seriesKey,
  rule,
  seriesConfig,
  detectedSegments,
  detectedIntroOutro,
  getCurrentTime,
  getDuration,
  onRuleChange,
  onSeriesConfigChange,
  onJumpToTime,
}: AdSkipSettingsModalProps) {
  const [form] = Form.useForm<AddCustomRangeFormValues>();
  const [introOutroForm] = Form.useForm<IntroOutroFormValues>();
  const [userScope, setUserScope] = useState<{
    context: string;
    scope: AdSkipScope;
  } | null>(null);

  const scopeContext = `${sourceKey}:${seriesKey}`;
  const hasSeriesOverride = Boolean(
    seriesKey &&
      (seriesConfig.skipMode !== undefined ||
        seriesConfig.enableAutoDetect !== undefined ||
        seriesConfig.enableAutoIntroOutro !== undefined ||
        seriesConfig.introSeconds !== undefined ||
        seriesConfig.outroSeconds !== undefined ||
        seriesConfig.customRanges.length > 0),
  );
  const effectiveScope: AdSkipScope = !seriesKey
    ? "source"
    : userScope?.context === scopeContext
      ? userScope.scope
      : hasSeriesOverride
        ? "series"
        : "source";

  useEffect(() => {
    if (open) {
      form.resetFields();
      const activeIntro =
        effectiveScope === "series" ? seriesConfig.introSeconds : rule.introSeconds;
      const activeOutro =
        effectiveScope === "series" ? seriesConfig.outroSeconds : rule.outroSeconds;

      introOutroForm.setFieldsValue({
        introText: activeIntro !== undefined ? formatAdTime(activeIntro) : "",
        outroText: activeOutro !== undefined ? formatAdTime(activeOutro) : "",
      });
    }
  }, [
    open,
    sourceKey,
    seriesKey,
    effectiveScope,
    rule.introSeconds,
    rule.outroSeconds,
    seriesConfig.introSeconds,
    seriesConfig.outroSeconds,
    form,
    introOutroForm,
  ]);

  const handleSourceModeChange = (value: string | number) => {
    const nextMode: AdSkipMode =
      value === "auto" || value === "manual" || value === "off" ? value : "manual";

    onRuleChange({
      ...rule,
      skipMode: nextMode,
    });
  };

  const handleSourceAutoDetectChange = (checked: boolean) => {
    onRuleChange({
      ...rule,
      enableAutoDetect: checked,
    });
  };

  const handleSeriesModeChange = (value: string | number) => {
    const nextSkipMode: AdSkipMode | undefined =
      value === "auto" || value === "manual" || value === "off" ? value : undefined;

    const nextConfig: SeriesAdSkipConfig = { ...seriesConfig };
    if (nextSkipMode === undefined) {
      delete nextConfig.skipMode;
    } else {
      nextConfig.skipMode = nextSkipMode;
    }

    onSeriesConfigChange(nextConfig);
  };

  const handleSeriesAutoDetectChange = (value: string | number) => {
    const nextAutoDetect: boolean | undefined =
      value === "on" ? true : value === "off" ? false : undefined;

    const nextConfig: SeriesAdSkipConfig = { ...seriesConfig };
    if (nextAutoDetect === undefined) {
      delete nextConfig.enableAutoDetect;
    } else {
      nextConfig.enableAutoDetect = nextAutoDetect;
    }

    onSeriesConfigChange(nextConfig);
  };

  const handleSourceAutoIntroOutroChange = (checked: boolean) => {
    onRuleChange({
      ...rule,
      enableAutoIntroOutro: checked,
    });
  };

  const handleSeriesAutoIntroOutroChange = (value: string | number) => {
    const nextValue: boolean | undefined =
      value === "on" ? true : value === "off" ? false : undefined;

    const nextConfig: SeriesAdSkipConfig = { ...seriesConfig };
    if (nextValue === undefined) {
      delete nextConfig.enableAutoIntroOutro;
    } else {
      nextConfig.enableAutoIntroOutro = nextValue;
    }

    onSeriesConfigChange(nextConfig);
  };

  const handleApplyDetectedIntroOutro = () => {
    introOutroForm.setFieldsValue({
      introText:
        detectedIntroOutro.introSeconds !== undefined
          ? formatAdTime(detectedIntroOutro.introSeconds)
          : introOutroForm.getFieldValue("introText"),
      outroText:
        detectedIntroOutro.outroSeconds !== undefined
          ? formatAdTime(detectedIntroOutro.outroSeconds)
          : introOutroForm.getFieldValue("outroText"),
    });
  };

  const applyIntroOutroUpdate = (
    introSeconds: number | undefined,
    outroSeconds: number | undefined,
  ) => {
    if (effectiveScope === "series") {
      const nextConfig: SeriesAdSkipConfig = { ...seriesConfig };
      if (introSeconds === undefined) {
        delete nextConfig.introSeconds;
      } else {
        nextConfig.introSeconds = introSeconds;
      }
      if (outroSeconds === undefined) {
        delete nextConfig.outroSeconds;
      } else {
        nextConfig.outroSeconds = outroSeconds;
      }
      onSeriesConfigChange(nextConfig);
      return;
    }

    const nextRule: SourceAdSkipRule = { ...rule };
    if (introSeconds === undefined) {
      delete nextRule.introSeconds;
    } else {
      nextRule.introSeconds = introSeconds;
    }
    if (outroSeconds === undefined) {
      delete nextRule.outroSeconds;
    } else {
      nextRule.outroSeconds = outroSeconds;
    }
    onRuleChange(nextRule);
  };

  const handleSaveIntroOutro = (values: IntroOutroFormValues) => {
    const introRaw = values.introText?.trim() ?? "";
    const outroRaw = values.outroText?.trim() ?? "";
    const nextIntro = introRaw ? parseAdTime(introRaw) : undefined;
    const nextOutro = outroRaw ? parseAdTime(outroRaw) : undefined;

    if (nextIntro === null || nextOutro === null) {
      return;
    }

    applyIntroOutroUpdate(nextIntro, nextOutro);
  };

  const handleClearIntroOutro = () => {
    introOutroForm.setFieldsValue({ introText: "", outroText: "" });
    applyIntroOutroUpdate(undefined, undefined);
  };

  const handleFillIntroCurrent = () => {
    introOutroForm.setFieldValue("introText", formatAdTime(getCurrentTime()));
  };

  const handleFillOutroRemaining = () => {
    const duration = getDuration();
    const current = getCurrentTime();
    const remaining =
      Number.isFinite(duration) && duration > current ? Math.max(0, duration - current) : 0;

    introOutroForm.setFieldValue("outroText", formatAdTime(remaining));
  };

  const handleDeleteCustomRange = (id: string) => {
    if (effectiveScope === "series") {
      onSeriesConfigChange({
        ...seriesConfig,
        customRanges: seriesConfig.customRanges.filter((item) => item.id !== id),
      });
      return;
    }

    onRuleChange({
      ...rule,
      customRanges: rule.customRanges.filter((item) => item.id !== id),
    });
  };

  const handleFillCurrentTime = (field: "startText" | "endText") => {
    form.setFieldValue(field, formatAdTime(getCurrentTime()));
  };

  const handleAddCustomRange = (values: AddCustomRangeFormValues) => {
    const start = parseAdTime(values.startText);
    const end = parseAdTime(values.endText);

    if (start === null || end === null || end <= start) {
      return;
    }

    const label = values.label?.trim() || undefined;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newRange: AdSkipRange = label ? { id, start, end, label } : { id, start, end };

    if (effectiveScope === "series") {
      onSeriesConfigChange({
        ...seriesConfig,
        customRanges: [...seriesConfig.customRanges, newRange],
      });
    } else {
      onRuleChange({
        ...rule,
        customRanges: [...rule.customRanges, newRange],
      });
    }

    form.resetFields();
  };

  const displaySourceName = sourceName.trim() || sourceKey || "当前视频源";
  const displaySeriesTitle = seriesTitle.trim() || "当前剧集";
  const activeCustomRanges =
    effectiveScope === "series" ? seriesConfig.customRanges : rule.customRanges;
  const seriesAutoDetectValue: SeriesAutoDetectValue =
    seriesConfig.enableAutoDetect === undefined
      ? "inherit"
      : seriesConfig.enableAutoDetect
        ? "on"
        : "off";
  const seriesAutoIntroOutroValue: SeriesAutoDetectValue =
    seriesConfig.enableAutoIntroOutro === undefined
      ? "inherit"
      : seriesConfig.enableAutoIntroOutro
        ? "on"
        : "off";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={560}
      title={
        <span className="inline-flex items-center gap-2">
          <ScissorOutlined />
          自动跳过设置
        </span>
      }
    >
      <div className="grid gap-4 pt-2">
        {seriesKey ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">配置范围</span>
            <Segmented<AdSkipScope>
              value={effectiveScope}
              onChange={(value) => {
                const nextScope: AdSkipScope =
                  value === "series" ? "series" : "source";
                setUserScope({ context: scopeContext, scope: nextScope });
              }}
              options={[
                { label: "仅本剧", value: "series" },
                { label: "当前源通用", value: "source" },
              ]}
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default-200/60 bg-default-100/40 px-3 py-2 text-xs text-default-600">
          {effectiveScope === "series" ? (
            <>
              <span>
                当前配置仅对「
                <strong className="text-foreground">
                  {displaySourceName} · {displaySeriesTitle}
                </strong>
                」全剧集生效
              </span>
              {seriesKey ? <Tag className="m-0">{seriesKey}</Tag> : null}
            </>
          ) : (
            <>
              <span>
                当前配置对「<strong className="text-foreground">{displaySourceName}</strong>」下所有剧集生效
              </span>
              {sourceKey ? <Tag className="m-0">{sourceKey}</Tag> : null}
            </>
          )}
        </div>

        {effectiveScope === "source" ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">跳过方式</span>
              <Segmented<AdSkipMode>
                value={rule.skipMode}
                onChange={handleSourceModeChange}
                options={[
                  { label: "自动跳过", value: "auto" },
                  { label: "手动跳过", value: "manual" },
                  { label: "关闭", value: "off" },
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="grid gap-0.5">
                <span className="text-sm font-medium text-foreground">
                  自动检测 m3u8 插播广告
                </span>
                <span className="text-xs text-default-500">
                  分析分片路径突变与重复广告切片，实时识别贴片与中插广告
                </span>
              </div>
              <Switch
                checked={rule.enableAutoDetect}
                onChange={handleSourceAutoDetectChange}
              />
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                本剧跳过方式
              </span>
              <Segmented<SeriesSkipModeValue>
                value={seriesConfig.skipMode ?? "inherit"}
                onChange={handleSeriesModeChange}
                options={[
                  { label: "跟随源", value: "inherit" },
                  { label: "自动跳过", value: "auto" },
                  { label: "手动跳过", value: "manual" },
                  { label: "关闭", value: "off" },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                本剧自动检测
              </span>
              <Segmented<SeriesAutoDetectValue>
                value={seriesAutoDetectValue}
                onChange={handleSeriesAutoDetectChange}
                options={[
                  { label: "跟随源", value: "inherit" },
                  { label: "开启", value: "on" },
                  { label: "关闭", value: "off" },
                ]}
              />
            </div>
          </div>
        )}

        <Divider className="my-0" />

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">
              跳过片头 / 片尾
            </span>
            <span className="text-xs text-default-500">
              自动跳过模式将跳过片头并在片尾切下一集；手动模式显示跳过按钮
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default-200/60 px-3 py-2">
            {effectiveScope === "source" ? (
              <>
                <div className="grid gap-0.5">
                  <span className="text-xs font-medium text-foreground">
                    自动检测片头 / 片尾
                  </span>
                  <span className="text-xs text-default-500">
                    根据弹幕空降坐标与片尾关键词自动识别（手动填写优先）
                  </span>
                </div>
                <Switch
                  checked={rule.enableAutoIntroOutro ?? true}
                  onChange={handleSourceAutoIntroOutroChange}
                />
              </>
            ) : (
              <>
                <span className="text-xs font-medium text-foreground">
                  本剧自动检测片头 / 片尾
                </span>
                <Segmented<SeriesAutoDetectValue>
                  value={seriesAutoIntroOutroValue}
                  onChange={handleSeriesAutoIntroOutroChange}
                  options={[
                    { label: "跟随源", value: "inherit" },
                    { label: "开启", value: "on" },
                    { label: "关闭", value: "off" },
                  ]}
                />
              </>
            )}
          </div>

          {detectedIntroOutro.introSeconds !== undefined ||
          detectedIntroOutro.outroSeconds !== undefined ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default-200/60 bg-default-100/30 px-3 py-1.5 text-xs">
              <Space size={6} wrap>
                <span className="text-default-500">弹幕识别：</span>
                {detectedIntroOutro.introSeconds !== undefined ? (
                  <Tag color="cyan" className="m-0">
                    片头 00:00 - {formatAdTime(detectedIntroOutro.introSeconds)}
                  </Tag>
                ) : null}
                {detectedIntroOutro.outroSeconds !== undefined ? (
                  <Tag color="cyan" className="m-0">
                    片尾 距结尾 {formatAdTime(detectedIntroOutro.outroSeconds)}
                  </Tag>
                ) : null}
              </Space>
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  onClick={handleApplyDetectedIntroOutro}
                >
                  填入下方
                </Button>
                {detectedIntroOutro.introSeconds !== undefined ? (
                  <Button
                    size="small"
                    type="link"
                    icon={<FastForwardOutlined />}
                    onClick={() => onJumpToTime(detectedIntroOutro.introSeconds! + 0.2)}
                  >
                    跳至片头结束
                  </Button>
                ) : null}
              </Space>
            </div>
          ) : (
            <p className="m-0 text-xs text-default-500">
              当前分集暂未从弹幕中识别到片头/片尾锚点，可在下方手动设置。
            </p>
          )}

          <Form
            form={introOutroForm}
            layout="vertical"
            onFinish={handleSaveIntroOutro}
            className="rounded-lg border border-default-200/60 p-3"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Form.Item
                label="片头时长（MM:SS 或秒数）"
                name="introText"
                className="mb-2"
                rules={[
                  {
                    validator(_, value: string | undefined) {
                      const trimmed = value?.trim() ?? "";
                      if (!trimmed || parseAdTime(trimmed) !== null) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error("格式支持 MM:SS、HH:MM:SS 或秒数"));
                    },
                  },
                ]}
              >
                <Input
                  placeholder={effectiveScope === "series" ? "留空跟随源，填 0 关闭" : "例如 01:30 或 90"}
                  suffix={
                    <Button
                      size="small"
                      type="link"
                      className="h-auto p-0 text-xs"
                      onClick={handleFillIntroCurrent}
                    >
                      设为当前
                    </Button>
                  }
                />
              </Form.Item>

              <Form.Item
                label="片尾时长（距结尾 MM:SS 或秒数）"
                name="outroText"
                className="mb-2"
                rules={[
                  {
                    validator(_, value: string | undefined) {
                      const trimmed = value?.trim() ?? "";
                      if (!trimmed || parseAdTime(trimmed) !== null) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error("格式支持 MM:SS、HH:MM:SS 或秒数"));
                    },
                  },
                ]}
              >
                <Input
                  placeholder={effectiveScope === "series" ? "留空跟随源，填 0 关闭" : "例如 02:00 或 120"}
                  suffix={
                    <Button
                      size="small"
                      type="link"
                      className="h-auto p-0 text-xs"
                      onClick={handleFillOutroRemaining}
                    >
                      设为剩余
                    </Button>
                  }
                />
              </Form.Item>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button size="small" onClick={handleClearIntroOutro}>
                清空
              </Button>
              <Button size="small" type="primary" htmlType="submit">
                保存片头片尾
              </Button>
            </div>
          </Form>
        </div>

        <Divider className="my-0" />

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">
              本集检测到的广告段
            </span>
            <Tag className="m-0" color={detectedSegments.length > 0 ? "warning" : "default"}>
              {detectedSegments.length} 段
            </Tag>
          </div>

          {detectedSegments.length === 0 ? (
            <p className="m-0 text-xs text-default-500">
              当前分集未检测到明显的 m3u8 插播广告切片。
            </p>
          ) : (
            <div className="grid max-h-40 gap-2 overflow-y-auto pr-1">
              {detectedSegments.map((segment, index) => {
                const durationSec = Math.max(1, Math.round(segment.end - segment.start));
                return (
                  <div
                    key={`${segment.start}-${segment.end}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-default-200/70 px-3 py-1.5 text-xs"
                  >
                    <Space size={6} wrap>
                      <Tag color="warning" className="m-0">
                        {formatAdTime(segment.start)} - {formatAdTime(segment.end)}
                      </Tag>
                      <span className="text-default-500">{durationSec} 秒</span>
                    </Space>
                    <Button
                      size="small"
                      type="link"
                      icon={<FastForwardOutlined />}
                      onClick={() => onJumpToTime(segment.end + 0.2)}
                    >
                      跳至结束
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <Divider className="my-0" />

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">
              {effectiveScope === "series"
                ? "本剧自定义广告范围"
                : "当前源自定义广告范围"}
            </span>
            <Tag className="m-0" color={activeCustomRanges.length > 0 ? "processing" : "default"}>
              {activeCustomRanges.length} 条
            </Tag>
          </div>

          {activeCustomRanges.length === 0 ? (
            <p className="m-0 text-xs text-default-500">
              {effectiveScope === "series"
                ? "暂无本剧自定义范围，可针对该源当前剧集统一添加广告时间段。"
                : "暂无自定义范围，可针对该视频源固定片头/片中广告时间段添加规则。"}
            </p>
          ) : (
            <div className="grid max-h-40 gap-2 overflow-y-auto pr-1">
              {activeCustomRanges.map((range) => {
                const durationSec = Math.max(1, Math.round(range.end - range.start));
                return (
                  <div
                    key={range.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-default-200/70 px-3 py-1.5 text-xs"
                  >
                    <Space size={6} wrap>
                      <Tag color="processing" className="m-0">
                        {formatAdTime(range.start)} - {formatAdTime(range.end)}
                      </Tag>
                      <span className="text-default-500">{durationSec} 秒</span>
                      {range.label ? (
                        <span className="text-foreground">{range.label}</span>
                      ) : null}
                    </Space>
                    <Space size={4}>
                      <Button
                        size="small"
                        type="link"
                        icon={<FastForwardOutlined />}
                        onClick={() => onJumpToTime(range.end + 0.2)}
                      >
                        跳至结束
                      </Button>
                      <Button
                        aria-label="删除广告范围"
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleDeleteCustomRange(range.id)}
                      />
                    </Space>
                  </div>
                );
              })}
            </div>
          )}

          <Form
            form={form}
            layout="vertical"
            onFinish={handleAddCustomRange}
            className="mt-1 rounded-lg border border-default-200/60 p-3"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Form.Item
                label="开始时间（如 00:15 或 15）"
                name="startText"
                className="mb-2"
                rules={[
                  { required: true, message: "请输入开始时间" },
                  {
                    validator(_, value: string | undefined) {
                      if (!value || parseAdTime(value) !== null) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error("格式支持 MM:SS、HH:MM:SS 或秒数"));
                    },
                  },
                ]}
              >
                <Input
                  placeholder="00:00"
                  suffix={
                    <Button
                      size="small"
                      type="link"
                      className="h-auto p-0 text-xs"
                      onClick={() => handleFillCurrentTime("startText")}
                    >
                      当前
                    </Button>
                  }
                />
              </Form.Item>

              <Form.Item
                label="结束时间（如 01:30 或 90）"
                name="endText"
                dependencies={["startText"]}
                className="mb-2"
                rules={[
                  { required: true, message: "请输入结束时间" },
                  {
                    validator(_, value: string | undefined) {
                      if (!value) {
                        return Promise.resolve();
                      }
                      const end = parseAdTime(value);
                      if (end === null) {
                        return Promise.reject(new Error("格式支持 MM:SS、HH:MM:SS 或秒数"));
                      }
                      const startRaw = form.getFieldValue("startText") as string | undefined;
                      const start = startRaw ? parseAdTime(startRaw) : null;
                      if (start !== null && end <= start) {
                        return Promise.reject(new Error("结束时间必须大于开始时间"));
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <Input
                  placeholder="01:30"
                  suffix={
                    <Button
                      size="small"
                      type="link"
                      className="h-auto p-0 text-xs"
                      onClick={() => handleFillCurrentTime("endText")}
                    >
                      当前
                    </Button>
                  }
                />
              </Form.Item>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <Form.Item
                label="备注标签（可选）"
                name="label"
                className="mb-0 min-w-44 flex-1"
              >
                <Input
                  placeholder={effectiveScope === "series" ? "例如：本剧中插广告" : "例如：片头广告"}
                  maxLength={24}
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" icon={<PlusOutlined />}>
                {effectiveScope === "series" ? "添加到本剧" : "添加到当前源"}
              </Button>
            </div>
          </Form>
        </div>
      </div>
    </Modal>
  );
}
