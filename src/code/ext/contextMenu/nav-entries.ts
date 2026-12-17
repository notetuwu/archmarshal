// The menu's entries of the language server, and whether each can work here: where the name leads (definition,
// type, implementations, references, peeks; those that lead nowhere are left out, see probe.ts) and rename.
import type { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import { Component, CornerDownRight, Pencil, ScanSearch, Shapes, Waypoints } from "lucide-react";
import type { Plan, Probe } from "./probe";
import type { Entry } from "./entries";

/** `nav`: where the name leads, in the order that fits the place; `rename`: rename, when the name can have it. */
export function navEntries(view: EditorView, probe: Probe, plan: Plan): { nav: Entry[]; rename: Entry[] } {
  const state = view.state,
    sel = state.selection.main;
  const plugin = LSPPlugin.get(view),
    server = plugin && plugin.client.connected ? plugin.client : null,
    caps = server?.serverCapabilities;
  const word = state.wordAt(sel.head),
    locked = state.readOnly ? i18n.t("codeTools:menu.readOnly") : "";
  /** A language server's entry: there has to be a server, it has to know how, and (for a name's) a name there. */
  const asks = (cap: keyof lsp.ServerCapabilities, cant: string, named = true) =>
    !server
      ? i18n.t("codeTools:menu.noServer")
      : caps && !caps[cap]
        ? cant
        : named && !word
          ? i18n.t("codeTools:menu.notOnName")
          : "";
  // Why each of the server's entries leads nowhere here, from its answers ("": it leads somewhere, or isn't known yet).
  const f = probe.facts,
    n = probe.spot.text,
    atDef = probe.facts.def ? probe.atDefinition() : false;
  const types = probe.otherTypes(),
    impls = probe.otherImpls();
  const defOff =
    asks("definitionProvider", i18n.t("codeTools:menu.cantDefinition")) ||
    (f.def && !f.def.length ? i18n.t("codeTools:menu.noDefinition", { name: n }) : "") ||
    (atDef ? i18n.t("codeTools:menu.atDefinition", { name: n }) : "");
  const typeOff =
    asks("typeDefinitionProvider", i18n.t("codeTools:menu.cantTypeDefinition")) ||
    (!types || types.length
      ? ""
      : !f.type!.length
        ? i18n.t("codeTools:menu.noTypeDefinition", { name: n })
        : i18n.t("codeTools:menu.typeHere", { name: n }));
  const implOff =
    asks("implementationProvider", i18n.t("codeTools:menu.cantImplementation")) ||
    (!impls || impls.length
      ? ""
      : !f.impl!.length
        ? i18n.t("codeTools:menu.noImplementations", { name: n })
        : i18n.t("codeTools:menu.noOtherImplementations", { name: n }));
  const refsOff =
    asks("referencesProvider", i18n.t("codeTools:menu.cantReferences")) ||
    (f.refs && !f.refs.length ? i18n.t("codeTools:menu.noReferences", { name: n }) : "");
  const go: Record<string, Entry> = {
    "editor.definition": {
      id: "editor.definition",
      icon: CornerDownRight,
      title: i18n.t("codeTools:menu.definition"),
      off: defOff,
    },
    "editor.typeDefinition": {
      id: "editor.typeDefinition",
      icon: Shapes,
      title: i18n.t("codeTools:menu.typeDefinition"),
      off: typeOff,
    },
    "editor.implementation": {
      id: "editor.implementation",
      icon: Component,
      title: i18n.t("codeTools:menu.implementations"),
      off: implOff,
    },
    "editor.references": {
      id: "editor.references",
      icon: Waypoints,
      title: i18n.t("codeTools:menu.references"),
      off: refsOff,
      tip: i18n.t("codeTools:menu.referencesTip"),
    },
    "editor.peekDefinition": {
      id: "editor.peekDefinition",
      icon: ScanSearch,
      title: i18n.t("codeTools:menu.peekDefinition"),
      off: defOff,
      tip: i18n.t("codeTools:menu.peekDefinitionTip"),
    },
    "editor.peekImplementation": {
      id: "editor.peekImplementation",
      icon: ScanSearch,
      title: i18n.t("codeTools:menu.peekImplementations"),
      off: implOff,
      tip: i18n.t("codeTools:menu.peekImplementationsTip"),
    },
  };
  const order = plan.atDef
    ? [
        "editor.references",
        "editor.implementation",
        "editor.peekImplementation",
        "editor.typeDefinition",
        "editor.definition",
        "editor.peekDefinition",
      ]
    : [
        "editor.definition",
        "editor.typeDefinition",
        "editor.implementation",
        "editor.references",
        "editor.peekDefinition",
        "editor.peekImplementation",
      ];
  const nav = order.filter((id) => plan.shown.has(id)).map((id) => go[id]);
  const rename: Entry[] = plan.shown.has("editor.rename")
    ? [
        {
          id: "editor.rename",
          icon: Pencil,
          title: i18n.t("codeTools:menu.rename"),
          off: locked || asks("renameProvider", i18n.t("codeTools:menu.cantRename")) || f.renameOff || "",
        },
      ]
    : [];
  return { nav, rename };
}
