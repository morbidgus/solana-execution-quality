import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_DEMO } from "@/lib/demo";
import { DetailsSkeleton, HeroSkeleton, loadingMessage } from "./Skeleton";

const wallet = DEFAULT_DEMO.wallet;
const hero = (demo: boolean, leaving = false) =>
  renderToStaticMarkup(createElement(HeroSkeleton, { wallet, demo, label: "Net hidden cost", leaving }));
/** The text the live region announces. */
const status = (html: string) => /<span role="status">(.*?)<\/span>/.exec(html)?.[1];

describe("report skeleton", () => {
  it("says a demo is a replay, without a timer", () => {
    expect(status(hero(true))).toBe("Replaying the recorded run for 6kD1…kTRo…");
    expect(hero(true)).not.toContain("elapsed");
  });

  it("says what a live run does, with an elapsed counter that is not announced", () => {
    expect(status(hero(false))).toBe(loadingMessage(wallet, false));
    expect(hero(false)).toMatch(/<span class="num elapsed" aria-hidden="true">.*0 s elapsed<\/span>/);
  });

  it("is hidden from assistive technology once the report is in", () => {
    expect(hero(true, true)).toMatch(/^<div class="[^"]*leaving" aria-hidden="true">/);
  });

  it("keeps the report's headings real", () => {
    const html = renderToStaticMarkup(createElement(DetailsSkeleton, { leaving: false }));
    for (const title of ["Execution<br/> by fill", "How the total adds up", "Worst fills"]) expect(html).toContain(title);
    expect(html.match(/<tr>/g)).toHaveLength(7);
  });
});
