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
  Tabs,
  Tag,
} from "antd";
import { useEffect, useState } from "react";
import {
  type AdSkipMode,
  type AdSkipRange,
  type AdSkipSegment,
  type DetectedIntroOutro,
  type SeriesAdSkipConfig,
  type SourceAdSkipRule,
  defaultIntroOutroSkipMode,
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

type AdSkipSettingsTab = "ad" | "intro-outro";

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
  const [activeTab, setActiveTab] = useState<AdSkipSettingsTab>("ad");

  useEffect(() => {
    if (open) {
      form.resetFields();
      introOutroForm.setFieldsValue({
        introText:
          seriesConfig.introSeconds !== undefined
            ? formatAdTime(seriesConfig.introSeconds)
            : "",
        outroText:
          seriesConfig.outroSeconds !== undefined
            ? formatAdTime(seriesConfig.outroSeconds)
            : "",
      });
    }
  }, [
    open,
    sourceKey,
    seriesKey,
    seriesConfig.introSeconds,
    seriesConfig.outroSeconds,
    form,
    introOutroForm,
  ]);

  const handleSourceModeChange = (value: string | number) => {
    const nextMode: AdSkipMode =
      value === "auto" || value === "manual" || value === "off" ? value : "auto";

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

  const handleIntroOutroModeChange = (value: string | number) => {
    const nextMode: AdSkipMode =
      value === "auto" || value === "manual" || value === "off"
        ? value
        : defaultIntroOutroSkipMode;

    onSeriesConfigChange({
      ...seriesConfig,
      introOutroSkipMode: nextMode,
    });
  };

  const handleIntroOutroAutoDetectChange = (checked: boolean) => {
    onSeriesConfigChange({
      ...seriesConfig,
      enableAutoIntroOutro: checked,
    });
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

    onRuleChange({
      ...rule,
      customRanges: [...rule.customRanges, newRange],
    });

    form.resetFields();
  };

  const displaySourceName = sourceName.trim() || sourceKey || "当前视频源";
  const displaySeriesTitle = seriesTitle.trim() || "当前剧集";
  const introOutroSkipMode =
    seriesConfig.introOutroSkipMode ??
    seriesConfig.skipMode ??
    defaultIntroOutroSkipMode;
  const introOutroAutoDetect = seriesConfig.enableAutoIntroOutro ?? true;

  const adTabContent = (
    <div className="grid gap-4 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default-200/60 bg-default-100/40 px-3 py-2 text-xs text-default-600">
        <span>
          当前配置对「<strong className="text-foreground">{displaySourceName}</strong>」下所有剧集生效
        </span>
        {sourceKey ? <Tag className="m-0">{sourceKey}</Tag> : null}
      </div>

      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">广告跳过方式</span>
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
            当前源自定义广告范围
          </span>
          <Tag className="m-0" color={rule.customRanges.length > 0 ? "processing" : "default"}>
            {rule.customRanges.length} 条
          </Tag>
        </div>

        {rule.customRanges.length === 0 ? (
          <p className="m-0 text-xs text-default-500">
            暂无自定义范围，可针对该视频源固定贴片/中插广告时间段添加规则。
          </p>
        ) : (
          <div className="grid max-h-40 gap-2 overflow-y-auto pr-1">
            {rule.customRanges.map((range) => {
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
              <Input placeholder="例如：贴片广告" maxLength={24} />
            </Form.Item>
            <Button type="primary" htmlType="submit" icon={<PlusOutlined />}>
              添加到当前源
            </Button>
          </div>
        </Form>
      </div>
    </div>
  );

  const introOutroTabContent = (
    <div className="grid gap-4 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default-200/60 bg-default-100/40 px-3 py-2 text-xs text-default-600">
        <span>
          当前配置仅对「
          <strong className="text-foreground">
            {displaySourceName} · {displaySeriesTitle}
          </strong>
          」全剧集生效
        </span>
        {seriesKey ? <Tag className="m-0">{seriesKey}</Tag> : null}
      </div>

      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">
            片头 / 片尾跳过方式
          </span>
          <Segmented<AdSkipMode>
            value={introOutroSkipMode}
            onChange={handleIntroOutroModeChange}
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
              自动检测片头 / 片尾
            </span>
            <span className="text-xs text-default-500">
              根据弹幕空降坐标与片尾关键词自动识别（手动填写优先）
            </span>
          </div>
          <Switch
            checked={introOutroAutoDetect}
            onChange={handleIntroOutroAutoDetectChange}
          />
        </div>
      </div>

      <Divider className="my-0" />

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">
            跳过片头 / 片尾时长
          </span>
          <span className="text-xs text-default-500">
            自动模式跳过片头并在片尾切下一集；手动模式显示跳过按钮
          </span>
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
                placeholder="例如 01:30 或 90（填 0 关闭）"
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
                placeholder="例如 02:00 或 120（填 0 关闭）"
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
    </div>
  );

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={580}
      title={
        <span className="inline-flex items-center gap-2">
          <ScissorOutlined />
          自动跳过设置
        </span>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key === "intro-outro" ? "intro-outro" : "ad")}
        items={[
          {
            key: "ad",
            label: "跳过广告（按源）",
            children: adTabContent,
          },
          {
            key: "intro-outro",
            label: "跳过片头 / 片尾（按剧+源）",
            children: introOutroTabContent,
          },
        ]}
      />
    </Modal>
  );
}
