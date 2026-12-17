// The chat's own commands of the message box ("/" lists them, slash.tsx): compact, context, clear, model, usage,
// copy, export, rename, plan and auto, settings, keys and help.
import type { SlashCommand } from "../slash";
import { run as runCommand } from "../commands";
import { api } from "../api";
import type { C7 } from "./ctx";
import type { Shown } from "./types";

export function chatCommands(c: C7): SlashCommand[] {
  const { t, messages, code, squeeze, ring, setRingOpen, setFileNote, formEl, models, onModel, title, theme } = c;
  const { id, onChanged, setText, box } = c;
  const lastAnswer = () =>
    [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && (m.parts || []).some((p) => p.type === "text" && p.text.trim()));
  const answerText = (m: Shown | undefined) =>
    (m?.parts || [])
      .flatMap((p) => (p.type === "text" ? [p.text.trim()] : []))
      .filter(Boolean)
      .join("\n\n");
  return [
    {
      name: "compact",
      group: t("slash.group"),
      about: t("slash.compact"),
      ...(code.on ? { hint: t("slash.compactHint") } : {}),
      run: (arg) => void squeeze(arg),
    },
    {
      name: "context",
      group: t("slash.group"),
      about: t("slash.context"),
      run: () => {
        if (ring) setRingOpen(true);
        else setFileNote(t("slash.contextEmpty"));
      },
    },
    {
      name: "clear",
      also: ["new", "reset"],
      group: t("slash.group"),
      about: t("slash.clear"),
      run: () => runCommand("chat.new"),
    },
    {
      name: "model",
      group: t("slash.group"),
      hint: t("slash.modelHint"),
      about: t("slash.model"),
      run: (arg) => {
        if (!arg) return formEl.current?.querySelector<HTMLButtonElement>(".model-btn")?.click();
        const words = arg.toLowerCase().split(/\s+/),
          hit = models.models.filter((m) =>
            words.every((w) => `${m.name} ${m.provider} ${m.id}`.toLowerCase().includes(w)),
          );
        if (hit.length) {
          onModel(hit[0].id);
          setFileNote(t("slash.modelPicked", { model: hit[0].name }));
        } else setFileNote(t("slash.modelNotFound", { name: arg }));
      },
    },
    {
      name: "usage",
      also: ["cost", "limits"],
      group: t("slash.group"),
      about: t("slash.usage"),
      run: () => runCommand("settings.usage"),
    },
    {
      name: "copy",
      group: t("slash.group"),
      about: t("slash.copy"),
      run: () => {
        const said = answerText(lastAnswer());
        if (!said) return setFileNote(t("slash.copyNone"));
        navigator.clipboard.writeText(said).then(
          () => setFileNote(t("common:actions.copied")),
          () => setFileNote(t("slash.copyError")),
        );
      },
    },
    {
      name: "export",
      group: t("slash.group"),
      about: t("slash.export"),
      run: () => {
        if (!messages.length) return setFileNote(t("slash.exportEmpty"));
        const md =
          `# ${title.current || t("slash.exportTitle")}\n\n` +
          messages
            .map(
              (m) =>
                `## ${m.role === "user" ? t("slash.exportYou") : theme.brand}\n\n${m.role === "user" ? (m.text || "").trim() : answerText(m)}`,
            )
            .join("\n\n") +
          "\n";
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
        a.download = `${
          (title.current || "chat")
            .replace(/[\\/:*?"<>|]+/g, " ")
            .trim()
            .slice(0, 60) || "chat"
        }.md`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      },
    },
    {
      name: "rename",
      group: t("slash.group"),
      hint: t("slash.renameHint"),
      about: t("slash.rename"),
      run: (arg) => {
        if (!id.current) return setFileNote(t("slash.renameNoChat"));
        if (!arg) return setFileNote(t("slash.renameNoName"));
        api(`/api/chats/${id.current}`, { method: "PATCH", body: JSON.stringify({ title: arg }) }).then(
          () => {
            title.current = arg.slice(0, 80);
            onChanged();
            setFileNote(t("slash.renamed"));
          },
          (e) => setFileNote(t("slash.renameError", { error: (e as Error).message })),
        );
      },
    },
    ...(code.on && code.setMode
      ? ([
          { name: "plan", group: t("slash.group"), about: t("slash.plan"), run: () => code.setMode!("plan") },
          { name: "auto", group: t("slash.group"), about: t("slash.auto"), run: () => code.setMode!("edits") },
        ] satisfies SlashCommand[])
      : []),
    {
      name: "settings",
      also: ["config"],
      group: t("slash.group"),
      about: t("slash.settings"),
      run: () => runCommand("settings.open"),
    },
    {
      name: "keybindings",
      also: ["keys"],
      group: t("slash.group"),
      about: t("slash.keybindings"),
      run: () => runCommand("settings.keys"),
    },
    {
      name: "help",
      group: t("slash.group"),
      about: t("slash.help"),
      run: () => {
        setText("/");
        box.current?.focus();
      },
    },
  ];
}
