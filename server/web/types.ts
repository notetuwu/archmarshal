// What the web parts share: a search hit, a page read, the site of an address, and a signal with a time limit.
export interface Hit {
  url: string;
  title: string;
  snippet: string;
  site: string;
  /** YYYY-MM-DD, when the search engine knows it. */ date?: string;
}
export interface Page {
  url: string;
  title: string;
  site: string;
  date?: string;
  text: string;
}

export const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The caller's signal, or the time limit when that comes first. */
export const within = (signal: AbortSignal, ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
