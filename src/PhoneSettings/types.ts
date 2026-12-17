// What the server says of phone access (/api/remote): on or off, the paired phones, pairing, Tailscale's setup.

export interface Setup {
  step: "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
  link?: string;
  error?: string;
}
export interface Remote {
  on: boolean;
  devices: { id: string; name: string; added: number; seen: number }[];
  pairing: { until: number } | null;
  setup: Setup | null;
  tailscale: { installed: boolean; state: string; name: string; serving: boolean };
}
