// Gmail's search words for Mail's search suggestions, and what can follow each one: data, and the dates offered.
/** Gmail's search words, and the key of the hint beside each. */
export const OPS: [string, string][] = [
  ["from", "suggest.op.from"],
  ["to", "suggest.op.to"],
  ["cc", "suggest.op.cc"],
  ["bcc", "suggest.op.bcc"],
  ["subject", "suggest.op.subject"],
  ["has", "suggest.op.has"],
  ["is", "suggest.op.is"],
  ["in", "suggest.op.in"],
  ["label", "suggest.op.label"],
  ["category", "suggest.op.category"],
  ["filename", "suggest.op.filename"],
  ["newer_than", "suggest.op.newerThan"],
  ["older_than", "suggest.op.olderThan"],
  ["after", "suggest.op.after"],
  ["before", "suggest.op.before"],
  ["larger", "suggest.op.larger"],
  ["smaller", "suggest.op.smaller"],
  ["list", "suggest.op.list"],
  ["deliveredto", "suggest.op.deliveredTo"],
];
export const PEOPLE = new Set(["from", "to", "cc", "bcc", "deliveredto", "list"]);
/** What can follow a search word, and the key of its hint ("" for none). */
export const NONE = "";
export const VALUES: Record<string, [string, string][]> = {
  has: [
    ["attachment", "suggest.value.attachment"],
    ["drive", "suggest.value.drive"],
    ["document", "suggest.value.document"],
    ["spreadsheet", "suggest.value.spreadsheet"],
    ["presentation", "suggest.value.presentation"],
    ["youtube", "suggest.value.youtube"],
    ["userlabels", "suggest.value.userLabels"],
    ["nouserlabels", "suggest.value.noUserLabels"],
    ["yellow-star", "suggest.value.yellowStar"],
  ],
  is: [
    ["unread", NONE],
    ["read", NONE],
    ["starred", NONE],
    ["important", NONE],
    ["snoozed", NONE],
    ["muted", NONE],
  ],
  in: [
    ["inbox", NONE],
    ["sent", NONE],
    ["drafts", NONE],
    ["spam", NONE],
    ["trash", "suggest.value.trash"],
    ["anywhere", "suggest.value.anywhere"],
    ["snoozed", NONE],
    ["chats", NONE],
  ],
  category: [
    ["primary", NONE],
    ["promotions", NONE],
    ["social", NONE],
    ["updates", NONE],
    ["forums", NONE],
    ["reservations", NONE],
    ["purchases", NONE],
  ],
  filename: [
    ["pdf", NONE],
    ["docx", NONE],
    ["xlsx", NONE],
    ["pptx", NONE],
    ["jpg", NONE],
    ["png", NONE],
    ["zip", NONE],
    ["ics", "suggest.value.ics"],
  ],
  newer_than: [
    ["1d", "suggest.value.day"],
    ["7d", "suggest.value.week"],
    ["1m", "suggest.value.month"],
    ["3m", "suggest.value.threeMonths"],
    ["1y", "suggest.value.year"],
  ],
  older_than: [
    ["7d", "suggest.value.week"],
    ["1m", "suggest.value.month"],
    ["6m", "suggest.value.sixMonths"],
    ["1y", "suggest.value.year"],
    ["2y", "suggest.value.twoYears"],
  ],
  larger: [
    ["1M", NONE],
    ["5M", NONE],
    ["10M", NONE],
    ["20M", NONE],
  ],
  smaller: [
    ["100K", NONE],
    ["1M", NONE],
    ["5M", NONE],
  ],
};
/** Sizes as the language writes them, beside larger:/smaller:. */
export const SIZES: Record<string, [number, string]> = {
  "100K": [100, "kilobyte"],
  "1M": [1, "megabyte"],
  "5M": [5, "megabyte"],
  "10M": [10, "megabyte"],
  "20M": [20, "megabyte"],
};
export const ymd = (d: Date) =>
  `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
export function dates(): [string, string][] {
  const ago = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  return [
    [ymd(new Date()), "suggest.value.today"],
    [ymd(ago(1)), "suggest.value.yesterday"],
    [ymd(ago(7)), "suggest.value.weekAgo"],
    [ymd(ago(30)), "suggest.value.monthAgo"],
    [ymd(new Date(new Date().getFullYear(), 0, 1)), "suggest.value.yearStart"],
  ];
}
export const labelWord = (name: string) => name.toLowerCase().replace(/[\s/&]+/g, "-");
