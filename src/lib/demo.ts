// Wallets with a recorded run in fixtures/, served by the offline demo mode (?demo=1).
export interface DemoWallet {
  wallet: string;
  dir: string; // under fixtures/
  label: string;
  /** One or two words for the compact wallet switcher. */
  short: string;
  blurb: string;
}

export const DEMO_WALLETS: DemoWallet[] = [
  {
    wallet: "6kD1by4DuFkkLvFmBDW4fiDqgD513dZmJsJ3X6zTkTRo",
    dir: "demo-6kD1",
    label: "Active trader, liquid pools",
    short: "Liquid",
    blurb: "82 swap legs, 8 DEXes, ~$115k. Almost everything priced against same-pool peers.",
  },
  {
    wallet: "76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j",
    dir: "demo-76xX",
    label: "Illiquid example",
    short: "Illiquid",
    blurb: "Mostly trades a thin pool where it is the only trader; needs the cross-pool tier.",
  },
  {
    wallet: "Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK",
    dir: "demo-Ctd7",
    label: "Launch-stage example",
    short: "Launch-stage",
    blurb:
      "Buys memecoins at launch on pump.fun / PumpSwap. Most fills land in fast markets, where a ±60s benchmark is unreliable.",
  },
];

export const DEFAULT_DEMO = DEMO_WALLETS[0]!;

export const findDemo = (wallet: string) => DEMO_WALLETS.find((d) => d.wallet === wallet);
