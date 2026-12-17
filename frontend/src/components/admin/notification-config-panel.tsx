"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Code2,
  History,
  Mail,
  RefreshCw,
  Search,
  Send,
  Server,
} from "lucide-react";
import { Pagination } from "@/components/common/pagination";
import {
  channelLabel,
  extractTemplateVariables,
  getTemplateMeta,
  presentNotificationLog,
  TEMPLATE_GROUPS,
  type TemplateGroupId,
} from "@/components/admin/notification-metadata";
import {
  getNotificationLogs,
  getNotificationSettings,
  getNotificationTemplates,
  sendTestNotification,
  updateNotificationSettings,
  updateNotificationTemplates,
  type NotificationLogEntry,
  type NotificationSettings,
  type NotificationTemplate,
  type NotificationTemplatesMap,
} from "@/lib/api";

type NotificationSettingsForm = {
  provider: "mock" | "smtp" | "resend" | "brevo";
  smtpService: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  passwordConfigured: boolean;
};

const EMPTY_SETTINGS: NotificationSettingsForm = {
  provider: "mock",
  smtpService: "",
  smtpHost: "",
  smtpPort: "",
  smtpSecure: false,
  smtpUser: "",
  smtpPassword: "",
  fromEmail: "",
  fromName: "",
  replyTo: "",
  passwordConfigured: false,
};

const DEFAULT_TEST_TEMPLATE = "booking.created";
const TEMPLATES_PER_PAGE = 4;

type LogFilter = "all" | "sent" | "failed" | "config";

function toFormSettings(settings: NotificationSettings): NotificationSettingsForm {
  return {
    provider: settings.provider,
    smtpService: settings.smtp.service ?? "",
    smtpHost: settings.smtp.host ?? "",
    smtpPort: settings.smtp.port ? String(settings.smtp.port) : "",
    smtpSecure: settings.smtp.secure,
    smtpUser: settings.smtp.user ?? "",
    smtpPassword: "",
    fromEmail: settings.smtp.fromEmail ?? "",
    fromName: settings.smtp.fromName ?? "",
    replyTo: settings.smtp.replyTo ?? "",
    passwordConfigured: settings.smtp.passwordConfigured,
  };
}

function toTemplateList(templates: NotificationTemplatesMap) {
  return Object.entries(templates).sort(([a], [b]) => a.localeCompare(b, "vi"));
}

export function NotificationConfigPanel() {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [settingsForm, setSettingsForm] = useState<NotificationSettingsForm>(EMPTY_SETTINGS);
  const [templates, setTemplates] = useState<NotificationTemplatesMap>({});
  const [logs, setLogs] = useState<NotificationLogEntry[]>([]);
  const [refreshingLogs, setRefreshingLogs] = useState(false);

  const [templateSearch, setTemplateSearch] = useState("");
  const [templateGroup, setTemplateGroup] = useState<TemplateGroupId>("all");
  const [templatePage, setTemplatePage] = useState(1);
  const [logFilter, setLogFilter] = useState<LogFilter>("all");

  const [savingSettings, setSavingSettings] = useState(false);
  const [savingTemplates, setSavingTemplates] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const [testEmail, setTestEmail] = useState("");
  const [testTemplateKey, setTestTemplateKey] = useState(DEFAULT_TEST_TEMPLATE);
  const [testRecipientName, setTestRecipientName] = useState("");
  const [testDataJson, setTestDataJson] = useState('{\n  "recipientName": "Khách hàng",\n  "bookingId": "BK-001"\n}');

  const templateEntries = useMemo(() => toTemplateList(templates), [templates]);

  const filteredTemplateEntries = useMemo(() => {
    const keyword = templateSearch.trim().toLowerCase();
    return templateEntries.filter(([key, tpl]) => {
      const meta = getTemplateMeta(key);
      if (templateGroup !== "all" && meta.group !== templateGroup) {
        return false;
      }
      if (!keyword) return true;
      return (
        key.toLowerCase().includes(keyword) ||
        meta.label.toLowerCase().includes(keyword) ||
        meta.description.toLowerCase().includes(keyword) ||
        tpl.subject.toLowerCase().includes(keyword) ||
        tpl.title.toLowerCase().includes(keyword)
      );
    });
  }, [templateEntries, templateGroup, templateSearch]);

  const presentedLogs = useMemo(
    () =>
      logs.map((entry) => ({
        entry,
        view: presentNotificationLog(entry),
      })),
    [logs],
  );

  const filteredLogs = useMemo(() => {
    if (logFilter === "all") return presentedLogs;
    return presentedLogs.filter((item) => item.view.category === logFilter);
  }, [presentedLogs, logFilter]);

  useEffect(() => {
    setTemplatePage(1);
  }, [templateGroup, templateSearch]);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setErrorMsg(null);

      try {
        const [settingsRes, templatesRes, logsRes] = await Promise.all([
          getNotificationSettings(),
          getNotificationTemplates(),
          getNotificationLogs(12),
        ]);

        if (!active) return;

        if (settingsRes.success && settingsRes.data) {
          setSettingsForm(toFormSettings(settingsRes.data));
        }

        if (templatesRes.success && templatesRes.data) {
          setTemplates(templatesRes.data);
          const keys = Object.keys(templatesRes.data);
          if (keys.length > 0 && !templatesRes.data[DEFAULT_TEST_TEMPLATE]) {
            setTestTemplateKey(keys[0]);
          }
        }

        if (logsRes.success && logsRes.data) {
          setLogs(logsRes.data);
        }
      } catch {
        if (active) {
          setErrorMsg("Không thể tải cấu hình thông báo.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, []);

  function showSuccess(message: string) {
    setSuccessMsg(message);
    window.setTimeout(() => setSuccessMsg(null), 3500);
  }

  async function reloadLogs() {
    setRefreshingLogs(true);
    try {
      const logsRes = await getNotificationLogs(12);
      if (logsRes.success && logsRes.data) setLogs(logsRes.data);
    } finally {
      setRefreshingLogs(false);
    }
  }

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingSettings(true);
    setErrorMsg(null);

    try {
      const port = settingsForm.smtpPort.trim() ? Number(settingsForm.smtpPort) : undefined;
      const res = await updateNotificationSettings({
        provider: settingsForm.provider,
        smtpService: settingsForm.smtpService.trim(),
        smtpHost: settingsForm.smtpHost.trim(),
        smtpPort: Number.isFinite(port) ? port : undefined,
        smtpSecure: settingsForm.smtpSecure,
        smtpUser: settingsForm.smtpUser.trim(),
        smtpPassword: settingsForm.smtpPassword.trim() || undefined,
        fromEmail: settingsForm.fromEmail.trim() || undefined,
        fromName: settingsForm.fromName.trim(),
        replyTo: settingsForm.replyTo.trim(),
      });

      if (!res.success) {
        setErrorMsg(res.message ?? "Không thể lưu cấu hình thông báo.");
        return;
      }

      if (res.data) {
        setSettingsForm(toFormSettings(res.data));
      } else {
        setSettingsForm((current) => ({ ...current, smtpPassword: "" }));
      }
      showSuccess("Đã lưu cấu hình thông báo.");
      await reloadLogs();
    } catch {
      setErrorMsg("Không thể lưu cấu hình thông báo.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveTemplates() {
    setSavingTemplates(true);
    setErrorMsg(null);

    try {
      const res = await updateNotificationTemplates(templates);
      if (!res.success) {
        setErrorMsg(res.message ?? "Không thể lưu mẫu thông báo.");
        return;
      }

      showSuccess("Đã lưu mẫu thông báo.");
      await reloadLogs();
    } catch {
      setErrorMsg("Không thể lưu mẫu thông báo.");
    } finally {
      setSavingTemplates(false);
    }
  }

  async function handleSendTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSendingTest(true);
    setErrorMsg(null);

    try {
      let data: Record<string, unknown> | undefined;
      const trimmed = testDataJson.trim();
      if (trimmed) {
        data = JSON.parse(trimmed) as Record<string, unknown>;
      }

      const res = await sendTestNotification({
        email: testEmail.trim(),
        templateKey: testTemplateKey,
        recipientName: testRecipientName.trim() || undefined,
        data,
      });

      if (!res.success) {
        setErrorMsg(res.message ?? "Không thể gửi email thử.");
        await reloadLogs();
        return;
      }

      showSuccess(res.message ?? "Đã gửi thử thông báo.");
      await reloadLogs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể gửi email thử.");
    } finally {
      setSendingTest(false);
    }
  }

  function updateTemplate(key: string, patch: Partial<NotificationTemplate>) {
    setTemplates((current) => ({
      ...current,
      [key]: {
        ...current[key],
        ...patch,
      },
    }));
  }

  const totalTemplatePages = Math.max(1, Math.ceil(filteredTemplateEntries.length / TEMPLATES_PER_PAGE));
  const currentTemplatePage = Math.min(templatePage, totalTemplatePages);
  const pagedTemplateEntries = filteredTemplateEntries.slice(
    (currentTemplatePage - 1) * TEMPLATES_PER_PAGE,
    currentTemplatePage * TEMPLATES_PER_PAGE,
  );

  return (
    <section className="space-y-8 rounded-xl border border-sand bg-white p-6 shadow-sm">
      {successMsg ? (
        <div className="flex items-center gap-2 rounded-lg border border-jade/30 bg-jade/5 px-4 py-3 text-sm text-jade">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="py-10 text-sm text-stone-400">Đang tải cấu hình thông báo...</div>
      ) : (
        <div className="space-y-8">
          {/* 1. Cấu hình kênh gửi & Danh tính gửi */}
          <form onSubmit={handleSaveSettings} className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-xl border border-sand bg-mist p-5">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-lotus" />
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink">Máy chủ &amp; Kênh gửi</h4>
                  <p className="text-xs text-stone-500">Chọn dịch vụ gửi email của hệ thống (Gmail SMTP, Resend, Brevo hoặc giả lập).</p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Nhà cung cấp gửi mail <span className="font-mono text-[11px] font-normal text-stone-400">(provider)</span>
                </label>
                <select
                  className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-antique"
                  value={settingsForm.provider}
                  onChange={(e) => setSettingsForm((current) => ({ ...current, provider: e.target.value as NotificationSettingsForm["provider"] }))}
                >
                  <option value="mock">Mock — Giả lập (chỉ ghi nhật ký, không gửi mail thật)</option>
                  <option value="smtp">SMTP — Gmail / Máy chủ thư doanh nghiệp</option>
                  <option value="resend">Resend — Gửi qua REST API</option>
                  <option value="brevo">Brevo — Gửi qua REST API</option>
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Dịch vụ SMTP <span className="font-mono text-[11px] font-normal text-stone-400">(service)</span>
                  </label>
                  <input
                    placeholder="VD: gmail"
                    className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.smtpService}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpService: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Máy chủ <span className="font-mono text-[11px] font-normal text-stone-400">(host)</span>
                  </label>
                  <input
                    placeholder="VD: smtp.gmail.com"
                    className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.smtpHost}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpHost: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Cổng kết nối <span className="font-mono text-[11px] font-normal text-stone-400">(port)</span>
                  </label>
                  <input
                    type="number"
                    placeholder="465 hoặc 587"
                    className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.smtpPort}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpPort: e.target.value }))}
                  />
                </div>
                <label className="flex items-center gap-3 self-end rounded-lg border border-sand bg-white px-3 py-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    checked={settingsForm.smtpSecure}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpSecure: e.target.checked }))}
                  />
                  <span>Bảo mật SSL/TLS (cổng 465)</span>
                </label>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-sand bg-white p-5">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-lotus" />
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink">Danh tính người gửi</h4>
                  <p className="text-xs text-stone-500">Tài khoản đăng nhập SMTP và tên hiển thị trong hộp thư của khách hàng.</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Tài khoản đăng nhập <span className="font-mono text-[11px] font-normal text-stone-400">(SMTP user)</span>
                  </label>
                  <input
                    placeholder="example@gmail.com"
                    className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.smtpUser}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpUser: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Mật khẩu ứng dụng <span className="font-mono text-[11px] font-normal text-stone-400">(App password)</span>
                  </label>
                  <input
                    type="password"
                    placeholder={settingsForm.passwordConfigured ? "Đã lưu sẵn, nhập mới nếu muốn đổi" : "Nhập mật khẩu ứng dụng SMTP"}
                    className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.smtpPassword}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, smtpPassword: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Email hiển thị gửi đi <span className="font-mono text-[11px] font-normal text-stone-400">(From email)</span>
                  </label>
                  <input
                    placeholder="noreply@cophuc.vn"
                    className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.fromEmail}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, fromEmail: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Tên thương hiệu hiển thị <span className="font-mono text-[11px] font-normal text-stone-400">(From name)</span>
                  </label>
                  <input
                    placeholder="Cổ Phục Heritage"
                    className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.fromName}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, fromName: e.target.value }))}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-600">
                    Email nhận phản hồi khi khách bấm Trả lời <span className="font-mono text-[11px] font-normal text-stone-400">(Reply-to)</span>
                  </label>
                  <input
                    placeholder="support@cophuc.vn"
                    className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                    value={settingsForm.replyTo}
                    onChange={(e) => setSettingsForm((current) => ({ ...current, replyTo: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-lg bg-lotus px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-oxblood disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingSettings ? "Đang lưu..." : "Lưu cấu hình kênh gửi"}
              </button>
            </div>
          </form>

          {/* 2. Mẫu thông báo */}
          <div className="space-y-4 rounded-xl border border-sand bg-mist p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-lotus" />
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink">
                    Mẫu thông báo ({filteredTemplateEntries.length}/{templateEntries.length})
                  </h4>
                  <p className="text-xs text-stone-500">
                    Quản lý nội dung gửi qua Email hoặc chuông trong ứng dụng. Giữ nguyên các từ trong ngoặc{" "}
                    <code className="rounded bg-white px-1 py-0.5 text-[11px] text-lotus">{"{{...}}"}</code> để hệ thống tự điền dữ liệu.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveTemplates}
                disabled={savingTemplates}
                className="rounded-lg border border-lotus bg-white px-4 py-2 text-sm font-semibold text-lotus transition hover:bg-lotus hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingTemplates ? "Đang lưu..." : "Lưu tất cả mẫu"}
              </button>
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_GROUPS.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setTemplateGroup(grp.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      templateGroup === grp.id
                        ? "bg-lotus text-white"
                        : "border border-sand bg-white text-stone-600 hover:border-lotus/50 hover:text-ink"
                    }`}
                  >
                    {grp.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full lg:w-72">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="Tìm theo tên hoặc mã mẫu..."
                  className="w-full rounded-lg border border-sand bg-white py-1.5 pl-8 pr-3 text-xs text-ink outline-none focus:border-antique"
                />
              </div>
            </div>

            {pagedTemplateEntries.length === 0 ? (
              <div className="rounded-xl border border-sand bg-white p-8 text-center text-sm text-stone-500">
                Không tìm thấy mẫu thông báo phù hợp bộ lọc.
              </div>
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {pagedTemplateEntries.map(([key, template]) => {
                  const meta = getTemplateMeta(key);
                  const variables = extractTemplateVariables(template.subject, template.title, template.body);
                  return (
                    <div key={key} className="flex flex-col justify-between rounded-xl border border-sand bg-white p-4 shadow-2xs">
                      <div>
                        <div className="mb-3 flex items-start justify-between gap-3 border-b border-sand/70 pb-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h5 className="font-semibold text-ink">{meta.label}</h5>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  meta.audience === "Khách hàng"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : meta.audience === "Nhân viên / Quản lý"
                                      ? "bg-amber-50 text-amber-800"
                                      : "bg-stone-100 text-stone-700"
                                }`}
                              >
                                {meta.audience}
                              </span>
                            </div>
                            <p className="text-xs text-stone-500">{meta.description}</p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <code className="rounded bg-mist px-1.5 py-0.5 font-mono text-[11px] text-stone-600">{key}</code>
                              {template.channels.length > 0 ? (
                                template.channels.map((ch) => (
                                  <span
                                    key={ch}
                                    className="rounded border border-sand bg-parchment/40 px-1.5 py-0.5 text-[10px] font-medium text-stone-600"
                                  >
                                    {channelLabel(ch)}
                                  </span>
                                ))
                              ) : (
                                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-400">Chưa chọn kênh</span>
                              )}
                            </div>
                          </div>

                          <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-sand bg-mist px-2.5 py-1 text-xs font-semibold text-stone-700">
                            <input
                              type="checkbox"
                              checked={template.enabled}
                              onChange={(e) => updateTemplate(key, { enabled: e.target.checked })}
                            />
                            <span>{template.enabled ? "Đang bật" : "Đang tắt"}</span>
                          </label>
                        </div>

                        <div className="space-y-3">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-stone-600">
                              Tiêu đề email <span className="font-mono text-[10px] font-normal text-stone-400">(Subject)</span>
                            </label>
                            <input
                              className="w-full rounded-lg border border-sand px-3 py-2 text-sm text-ink outline-none focus:border-antique"
                              value={template.subject}
                              onChange={(e) => updateTemplate(key, { subject: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-stone-600">
                              Tiêu đề thông báo trong ứng dụng <span className="font-mono text-[10px] font-normal text-stone-400">(Title)</span>
                            </label>
                            <input
                              className="w-full rounded-lg border border-sand px-3 py-2 text-sm text-ink outline-none focus:border-antique"
                              value={template.title}
                              onChange={(e) => updateTemplate(key, { title: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-stone-600">
                              Nội dung chi tiết <span className="font-mono text-[10px] font-normal text-stone-400">(Body)</span>
                            </label>
                            <textarea
                              rows={3}
                              className="w-full rounded-lg border border-sand px-3 py-2 text-sm text-ink outline-none focus:border-antique"
                              value={template.body}
                              onChange={(e) => updateTemplate(key, { body: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 space-y-2">
                        {variables.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                            <span>Biến tự động:</span>
                            {variables.map((v) => (
                              <code key={v} className="rounded bg-mist px-1.5 py-0.5 font-mono text-[10px] text-lotus">
                                {`{{${v}}}`}
                              </code>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-sand bg-mist px-3 py-2 text-xs font-medium text-stone-700">
                          <span className="text-stone-500">Kênh gửi:</span>
                          <label className="flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={template.channels.includes("email")}
                              onChange={(e) =>
                                updateTemplate(key, {
                                  channels: e.target.checked
                                    ? (Array.from(new Set([...(template.channels ?? []), "email"])) as NotificationTemplate["channels"])
                                    : template.channels.filter((channel) => channel !== "email"),
                                })
                              }
                            />
                            Email
                          </label>
                          <label className="flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={template.channels.includes("inApp")}
                              onChange={(e) =>
                                updateTemplate(key, {
                                  channels: e.target.checked
                                    ? (Array.from(new Set([...(template.channels ?? []), "inApp"])) as NotificationTemplate["channels"])
                                    : template.channels.filter((channel) => channel !== "inApp"),
                                })
                              }
                            />
                            Trong ứng dụng (In-app)
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <Pagination
              currentPage={currentTemplatePage}
              totalItems={filteredTemplateEntries.length}
              pageSize={TEMPLATES_PER_PAGE}
              onPageChange={setTemplatePage}
              itemLabel="mẫu"
            />
          </div>

          {/* 3. Gửi thử & Nhật ký gần đây */}
          <div className="grid gap-6 lg:grid-cols-3">
            <form onSubmit={handleSendTest} className="space-y-4 rounded-xl border border-sand bg-white p-5 lg:col-span-1">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-jade" />
                <div>
                  <h4 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink">Gửi email kiểm tra</h4>
                  <p className="text-xs text-stone-500">Kiểm tra cấu hình SMTP bằng cách gửi thử một mẫu tới hộp thư thật.</p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Email người nhận thử *</label>
                <input
                  required
                  type="email"
                  placeholder="tenban@gmail.com"
                  className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Mẫu muốn thử</label>
                <select
                  className="w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm text-ink outline-none focus:border-antique"
                  value={testTemplateKey}
                  onChange={(e) => setTestTemplateKey(e.target.value)}
                >
                  {templateEntries.map(([key]) => (
                    <option key={key} value={key}>
                      {getTemplateMeta(key).label} ({key})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Tên người nhận (tùy chọn)</label>
                <input
                  placeholder="VD: Nguyễn Văn A"
                  className="w-full rounded-lg border border-sand px-3 py-2 text-sm outline-none focus:border-antique"
                  value={testRecipientName}
                  onChange={(e) => setTestRecipientName(e.target.value)}
                />
              </div>

              <details className="rounded-lg border border-sand bg-mist/60 p-3">
                <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-stone-600">
                  <Code2 className="h-3.5 w-3.5 text-stone-500" />
                  <span>Dữ liệu biến mẫu JSON (dành cho kỹ thuật)</span>
                </summary>
                <textarea
                  rows={6}
                  className="mt-2 w-full rounded-lg border border-sand bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-antique"
                  value={testDataJson}
                  onChange={(e) => setTestDataJson(e.target.value)}
                />
              </details>

              <button
                type="submit"
                disabled={sendingTest}
                className="w-full rounded-lg bg-jade px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-forest disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sendingTest ? "Đang gửi..." : "Gửi email kiểm tra"}
              </button>
            </form>

            <div className="space-y-4 rounded-xl border border-sand bg-white p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-lotus" />
                  <div>
                    <h4 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink">Nhật ký gửi &amp; thay đổi gần đây</h4>
                    <p className="text-xs text-stone-500">Hiển thị dễ hiểu cho quản trị viên kèm dữ liệu kỹ thuật có thể mở rộng cho lập trình viên.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void reloadLogs()}
                  disabled={refreshingLogs}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sand px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-mist disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingLogs ? "animate-spin" : ""}`} />
                  <span>Làm mới</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: `Tất cả (${presentedLogs.length})` },
                    { id: "sent", label: `Đã gửi (${presentedLogs.filter((l) => l.view.category === "sent").length})` },
                    { id: "failed", label: `Gửi lỗi (${presentedLogs.filter((l) => l.view.category === "failed").length})` },
                    { id: "config", label: `Cấu hình (${presentedLogs.filter((l) => l.view.category === "config").length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLogFilter(tab.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      logFilter === tab.id
                        ? "bg-lotus text-white"
                        : "border border-sand bg-mist/60 text-stone-600 hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredLogs.length === 0 ? (
                <p className="rounded-xl border border-sand bg-mist/40 py-8 text-center text-sm text-stone-400">
                  Chưa có nhật ký nào trong nhóm này.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredLogs.map(({ entry, view }) => (
                    <article key={entry.id} className="rounded-xl border border-sand bg-mist/50 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${view.badgeClass}`}>
                              {view.badgeLabel}
                            </span>
                            <p className="text-sm font-semibold text-ink">{view.headline}</p>
                          </div>
                          <p className="text-xs text-stone-600">{view.subtitle}</p>
                        </div>
                        <time className="text-xs tabular-nums text-stone-500" dateTime={entry.createdAt}>
                          {new Date(entry.createdAt).toLocaleString("vi-VN")}
                        </time>
                      </div>

                      {view.details.length > 0 && (
                        <dl className="mt-3 grid gap-2 rounded-lg border border-sand/80 bg-white px-3 py-2.5 text-xs sm:grid-cols-2">
                          {view.details.map((item) => (
                            <div key={item.label} className="flex flex-col gap-0.5">
                              <dt className="text-[11px] text-stone-400">{item.label}</dt>
                              <dd className="font-medium text-ink">{item.value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}

                      {view.errorText && (
                        <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                          <strong>Lỗi kỹ thuật:</strong> {view.errorText}
                        </div>
                      )}

                      <details className="mt-2.5">
                        <summary className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-lotus">
                          <Code2 className="h-3 w-3" />
                          <span>Chi tiết kỹ thuật (Dev)</span>
                        </summary>
                        <div className="mt-2 space-y-1.5 rounded-lg border border-sand bg-white p-3 font-mono text-[11px] text-stone-600">
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              <strong>action:</strong> {entry.action}
                            </span>
                            <span>
                              <strong>entity:</strong> {entry.entityType}
                              {entry.entityId ? `#${entry.entityId}` : ""}
                            </span>
                          </div>
                          {view.rawJson ? (
                            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-mist/70 p-2 text-[11px] text-stone-700">
                              {view.rawJson}
                            </pre>
                          ) : null}
                        </div>
                      </details>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
