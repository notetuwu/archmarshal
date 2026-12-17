// What a peek is for (lsp/ says "definition", "type definition", "implementation" or "reference"), as whole
// sentences: the keys of the codeTools texts, written out. Only data.

const KIND_KEYS = {
  definition: {
    finding: "peek.definition.finding",
    findingAll: "peek.definition.findingAll",
    title: "peek.definition.title",
    titleAll: "peek.definition.titleAll",
    count: "peek.definition.count",
    countAll: "peek.definition.countAll",
    none: "peek.definition.none",
  },
  "type definition": {
    finding: "peek.typeDefinition.finding",
    findingAll: "peek.typeDefinition.findingAll",
    title: "peek.typeDefinition.title",
    titleAll: "peek.typeDefinition.titleAll",
    count: "peek.typeDefinition.count",
    countAll: "peek.typeDefinition.countAll",
    none: "peek.typeDefinition.none",
  },
  implementation: {
    finding: "peek.implementation.finding",
    findingAll: "peek.implementation.findingAll",
    title: "peek.implementation.title",
    titleAll: "peek.implementation.titleAll",
    count: "peek.implementation.count",
    countAll: "peek.implementation.countAll",
    none: "peek.implementation.none",
  },
  reference: {
    finding: "peek.reference.finding",
    findingAll: "peek.reference.findingAll",
    title: "peek.reference.title",
    titleAll: "peek.reference.titleAll",
    count: "peek.reference.count",
    countAll: "peek.reference.countAll",
    none: "peek.reference.none",
  },
};
export const kindKeys = (what: string) => KIND_KEYS[what as keyof typeof KIND_KEYS] || KIND_KEYS.reference;
