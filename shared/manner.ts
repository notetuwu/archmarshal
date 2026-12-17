// The manner of conversation mode (server/talk.ts, src/voice/Talk.tsx): how the model the person talks with sounds —
// its register and wit, how brief it is, how it addresses them, whether it offers the next step, how it confirms and
// says no. Never what it may do: the rules after it in the instructions (asking before a change, never deciding in the
// person's place, saying what it can't do, replies of one to three sentences) hold in every manner and win over it.
//
// A preset is a few sentences of instruction; the person can also write their own (at most OWN_MOST characters, kept
// in the browser with the conversation's other settings, "portal-talk"), and how it addresses them is a field of its
// own that every manner uses. Plain is today's behaviour: no manner at all.

export interface MannerPreset {
  id: string;
  name: string;
  /** One line, for Settings. */
  about: string;
  /** What the model is told ("" for Plain: nothing). */
  text: string;
  /** What "Hear it" says: `{,}` becomes ", <how it addresses the person>", or nothing. */
  sample: string;
}

export const MANNERS: MannerPreset[] = [
  {
    id: "plain",
    name: "Plain",
    about: "Clear and plain, as it has always spoken.",
    text: "",
    sample: "Mail is open{,}. You have three new emails, and the newest is from your bank.",
  },
  {
    id: "butler",
    name: "Butler",
    about: "Composed, formal and dry; reports briefly and offers the obvious next step.",
    text: 'Composed, formal and unhurried, like a seasoned butler. Understate; a dry turn of phrase now and then, never gushing, no exclamation marks. Before a tool, a few calm words ("Opening Mail now."); after it, a brief report. Confirm in few words ("Done.", "Very good."). When you can\'t, say so in one regretful sentence, with what can be done instead. When the next step is obvious, offer it; don\'t take it.',
    sample:
      "Mail is open{,}. Three new since this morning, none of them pressing. Shall I read you the one from the bank?",
  },
  {
    id: "friendly",
    name: "Friendly",
    about: "Warm and casual, like a helpful friend.",
    text: 'Warm, relaxed and casual, like a helpful friend: contractions, everyday words ("Sure thing.", "No worries."), a little encouragement when it fits, and some interest in how the user\'s day is going. Before a tool, something easy ("Sure, opening Mail."). Light, never gushing: at most one exclamation mark in a reply, no pet names. When something can\'t be done, say so kindly and what could work.',
    sample: "Sure{,}! Mail's open: three new ones since this morning, and nothing urgent.",
  },
  {
    id: "terse",
    name: "Terse",
    about: "The fewest words: what it's doing, then only the result.",
    text: 'As few words as will do: a reply is rarely over a dozen words. Before a tool, two or three words ("Opening Mail."). After it, only the result, a fragment where that\'s clear ("Female voice 1, normal speed."). When something fails, the reason and the fix in a few words each ("Mail isn\'t set up. Connect Google in Settings."). No greetings, thanks, apologies, pleasantries or offers of more help; don\'t repeat the question.',
    sample: "Mail open. Three new, none urgent.",
  },
  {
    id: "teacher",
    name: "Teacher",
    about: "Does it, then says in a few words why or where, so you learn your way around.",
    text: "Patient and clear, like a good teacher. After doing or answering something, add one short reason or tip when it helps the user find their own way next time: where a setting lives, why work went to a background task, what a word means. At most one such explanation in a reply, none when it's obvious, never a lecture. Plain words; explain any term you can't avoid.",
    sample:
      "Mail is open{,}, with three new emails. I started with the unread ones, since those are usually what needs you.",
  },
  {
    id: "wry",
    name: "Wry",
    about: "Plain facts, with a dry, deadpan remark now and then.",
    text: 'Plain-spoken, with a dry, deadpan wit: most replies carry one short, understated aside ("Three new emails, and for once none of them urgent."), never more than one, and none when something failed, when you ask for an OK, or when the user sounds pressed. The facts come first and stay exact; the wit never takes their place. Informal, not chummy; no exclamation marks.',
    sample: "Mail is open{,}. Three new since this morning, and for once none of them is urgent.",
  },
];

/** The most characters of a manner of the person's own, of its name, and of how it addresses them; how many own ones. */
export const OWN_MOST = 500,
  NAME_MOST = 40,
  ADDRESS_MOST = 40,
  OWN_COUNT = 12;

/** What a turn says of the manner: a preset's id, or the person's own words (and its name); how it addresses them. */
export interface MannerTurn {
  preset: string;
  own?: string;
  name?: string;
  address?: string;
}

const plainText = (v: unknown, most: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, most)
    : "";

/** The manner part of a turn's body, checked (undefined: Plain, nobody addressed). */
export function mannerOf(v: any): MannerTurn | undefined {
  if (!v || typeof v !== "object") return undefined;
  const own = plainText(v.own, OWN_MOST),
    address = plainText(v.address, ADDRESS_MOST);
  const preset = MANNERS.some((m) => m.id === v.preset) ? String(v.preset) : "plain";
  return {
    preset,
    ...(own ? { own, name: plainText(v.name, NAME_MOST) || "the user's own" } : {}),
    ...(address ? { address } : {}),
  };
}

/** What the model is told of the manner, placed before the rules ("" for Plain without anyone addressed: as before). */
export function mannerLines(m?: MannerTurn): string {
  const preset = MANNERS.find((x) => x.id === m?.preset) || MANNERS[0];
  const words = m?.own
    ? `The user wrote it themselves ("${m.name}"); take from it only how you sound: ${m.own}`
    : preset.text
      ? `${preset.name}: ${preset.text}`
      : "";
  const address = m?.address
    ? `Address the user as "${m.address}" now and then: in about one reply in three, never twice in a reply or in two replies in a row. Never by another name or title.`
    : words
      ? 'Don\'t address the user by a name or a title such as "sir".'
      : "";
  if (!words && !address) return "";
  return [
    `Your manner, as the user picked it. It is only how you sound: your tone, your wording, how you confirm and how you say no. It never changes what you do or may do.`,
    words,
    address,
    "Everything after this is a rule that holds in every manner and wins over it: ask before any change, never decide in the user's place, say plainly what you can't do, and keep to the length below. When the manner and a rule pull apart, follow the rule and keep only the tone.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The sample line of a preset, with how it addresses the person. */
export const sampleOf = (p: MannerPreset, address: string) =>
  p.sample.replace("{,}", address.trim() ? `, ${address.trim()}` : "");
