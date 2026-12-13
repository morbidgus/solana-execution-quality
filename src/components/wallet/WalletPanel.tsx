"use client";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import styled, { createGlobalStyle, keyframes } from "styled-components";
import { SOLANA_ADDRESS } from "@/lib/address";
import { findDemo } from "@/lib/demo";
import { PrimaryButton } from "../shared";
import type { WalletConnect } from "./useWalletConnect";
import { ConnectButton, ConnectStatus } from "./WalletConnect";

export const WALLET_PANEL_ID = "wallet-entry";

/** A bottom sheet where the header stacks into two rows; must match the breakpoint in Bar (App.tsx). */
const NARROW = "(max-width: 819px)";
const subscribeNarrow = (cb: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
export const useSheet = () =>
  useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

const GAP = 8;
const FOCUSABLE = "button:not(:disabled), input, a[href]";
const CONTROL = "a, button, input, select, textarea, summary, label";

/**
 * Part of this page, as opposed to something a wallet or browser extension added to it. Only the page counts as
 * "outside": using a provider's dialog must not dismiss the panel that opened it.
 */
const onPage = (t: EventTarget | null) =>
  t instanceof Element &&
  (t === document.body || t === document.documentElement || t.closest("main, footer, [data-wallet-backdrop]") !== null);

/**
 * "Analyze another wallet": a popover under its trigger, or a bottom sheet on narrow screens. It is portaled to <body>
 * because the header band clips its overflow. It isn't a native modal <dialog>: that would make a wallet's own in-page
 * dialog inert and paint over it. Instead App makes the page behind the sheet inert.
 */
export function WalletPanel({
  trigger,
  sheet,
  demo,
  draft,
  error,
  busy,
  pending,
  active,
  connection,
  onDraft,
  onSubmit,
  onConnectStart,
  onAnalyze,
  onClose,
}: {
  trigger: RefObject<HTMLButtonElement | null>;
  sheet: boolean;
  demo: boolean;
  draft: string;
  error: string | null;
  /** Any report is loading. */
  busy: boolean;
  /** The report that's loading is the one asked for here. */
  pending: boolean;
  /** Wallet of the report on screen. */
  active: string;
  connection: WalletConnect;
  onDraft: (value: string) => void;
  onSubmit: () => void;
  onConnectStart: () => void;
  onAnalyze: (address: string) => void;
  /** `restoreFocus` is false when the visitor moved on to another control. */
  onClose: (restoreFocus: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  /* ---------- placement ---------- */

  const place = useEffectEvent(() => {
    const el = panel.current;
    const anchor = trigger.current?.getBoundingClientRect();
    if (!el || !anchor) return;
    if (sheet) {
      el.style.top = el.style.left = "";
      return;
    }
    const page = document.documentElement.clientWidth;
    const left = Math.min(Math.max(anchor.right - el.offsetWidth, GAP), page - el.offsetWidth - GAP);
    el.style.left = `${left + window.scrollX}px`;
    el.style.top = `${anchor.bottom + GAP + window.scrollY}px`;
  });
  // After every render: submitting changes the trigger's label, which can move it.
  useLayoutEffect(() => place());
  useEffect(() => {
    const onResize = () => place();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  /** The on-screen keyboard covers the page without resizing it, so the sheet follows the part that's still visible. */
  useEffect(() => {
    const view = window.visualViewport;
    const el = panel.current;
    if (!sheet || !view || !el) return;
    const fit = () => {
      const covered = window.innerHeight - view.height - view.offsetTop;
      el.style.setProperty("--covered", `${Math.max(0, Math.round(covered))}px`);
      el.style.setProperty("--visible", `${Math.round(view.height)}px`);
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, [sheet]);

  /* ---------- focus and dismissal ---------- */

  // The sheet takes focus itself: focusing its field would raise the keyboard before anyone asked for it.
  const focusFirst = useEffectEvent(() => (sheet ? panel : input).current?.focus({ preventScroll: true }));
  useLayoutEffect(() => focusFirst(), []);

  // Picking a wallet removes the button that had focus.
  useEffect(() => {
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [connection.phase.kind]);

  const isOutside = useEffectEvent(
    (t: EventTarget | null) =>
      onPage(t) && !panel.current?.contains(t as Node) && !trigger.current?.contains(t as Node),
  );
  const close = useEffectEvent(onClose);
  useEffect(() => {
    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e.target);
    };
    // On click, not on press, so scrolling by touch and dragging a text selection out of the field don't dismiss.
    const onClick = (e: MouseEvent) => {
      if (!pressedOutside || !isOutside(e.target)) return;
      pressedOutside = false;
      const control = (e.target as Element).closest(CONTROL) !== null;
      // A click that only dismisses must not also pick a fill on the chart or in a table row.
      if (!control) e.stopPropagation();
      close(!control);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (!panel.current?.contains(e.target as Node) && !onPage(e.target)) return;
      e.stopPropagation();
      close(true);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  /** The sheet keeps Tab inside. The popover sits at the end of the document, so Tab is routed as if it followed its trigger. */
  const onTab = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const stops = [...panel.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel.current)) {
      e.preventDefault();
      (sheet ? last : trigger.current)?.focus();
    } else if (!e.shiftKey && at === last) {
      if (sheet) {
        e.preventDefault();
        first.focus();
      } else onClose(true); // focus is back on the trigger, and the browser now moves it one further
    }
  };

  /* ---------- form ---------- */

  const address = draft.trim();
  const goesLive = demo && SOLANA_ADDRESS.test(address) && !findDemo(address);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  const hint = demo
    ? "You’re viewing a recorded demo. Other addresses use live data."
    : pending
      ? "Pulling live data. This usually takes 10–40 seconds."
      : null;

  return createPortal(
    <>
      {sheet && (
        <>
          <LockScroll />
          <Backdrop data-wallet-backdrop />
        </>
      )}
      <Panel
        ref={panel}
        id={WALLET_PANEL_ID}
        role="dialog"
        aria-modal={sheet || undefined}
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        onKeyDown={onTab}
      >
        <header>
          <h2 id={`${id}-title`}>Analyze another wallet</h2>
          <button type="button" className="close" aria-label="Close" onClick={() => onClose(true)}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M1.5 1.5l11 11M12.5 1.5l-11 11" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
        </header>
        {hint && <p className="hint">{hint}</p>}
        <form onSubmit={submit} noValidate>
          <label htmlFor={`${id}-address`}>Solana wallet address</label>
          <input
            ref={input}
            id={`${id}-address`}
            className="mono"
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            readOnly={pending}
            placeholder="Paste a wallet address"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="go"
            aria-invalid={error !== null || undefined}
            aria-describedby={`${id}-error`}
          />
          <p id={`${id}-error`} className="error" aria-live="polite">
            {error}
          </p>
          {/* aria-disabled rather than disabled: it keeps focus while the report loads. */}
          <PrimaryButton type="submit" aria-disabled={busy || undefined}>
            {busy ? "Analyzing…" : goesLive ? "Analyze live" : "Analyze wallet"}
          </PrimaryButton>
        </form>
        <div className="own">
          <ConnectButton wallet={connection} disabled={busy} onStart={onConnectStart} />
          <ConnectStatus wallet={connection} active={active} disabled={busy} onAnalyze={onAnalyze} />
        </div>
      </Panel>
    </>,
    document.body,
  );
}

const LockScroll = createGlobalStyle`
  html { overflow: hidden; }
`;

const fade = keyframes`
  from { opacity: 0; }
`;
const slideUp = keyframes`
  from { transform: translateY(100%); }
`;

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10;
  background: rgb(12 4 11 / 0.72);
  animation: ${fade} 180ms var(--ease);
`;

const Panel = styled.div`
  position: absolute;
  z-index: 10;
  width: min(400px, calc(100vw - 16px));
  padding: 20px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 20px 48px rgb(12 4 11 / 0.55);
  animation: ${fade} 120ms var(--ease);
  &:focus {
    outline: none;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.1;
  }
  /* A 44px target whose icon lines up with the panel's padding. */
  .close {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    margin: -15px;
    margin-left: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--on-hero-2);
    cursor: pointer;
    transition: color 150ms var(--ease);
  }
  .hint {
    margin: 10px 0 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--on-hero-2);
    text-wrap: balance;
  }
  form {
    margin-top: 18px;
  }
  label {
    display: block;
    margin-bottom: 8px;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.4;
  }
  input {
    display: block;
    width: 100%;
    height: 48px;
    padding: 0 12px;
    border: 1px solid rgb(var(--ink-rgb) / 0.4);
    border-radius: 0;
    background: var(--bg);
    color: var(--ink);
    font-size: 14px;
    text-overflow: ellipsis;
    transition: border-color 140ms var(--ease);
  }
  input::placeholder {
    color: var(--on-hero-2);
    opacity: 1;
    font-family: var(--font-sans);
    font-size: 15px;
  }
  input:focus-visible {
    outline: 1px solid var(--ink);
    outline-offset: 0;
    border-color: var(--ink);
    border-radius: 0;
  }
  input[aria-invalid="true"] {
    border-color: var(--accent);
  }
  input:read-only {
    color: var(--on-hero-2);
  }
  .error {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .error:not(:empty) {
    margin-top: 8px;
    padding-left: 14px;
    position: relative;
  }
  .error:not(:empty)::before {
    content: "";
    position: absolute;
    left: 0;
    top: 6px;
    width: 6px;
    height: 6px;
    background: var(--accent);
  }
  ${PrimaryButton} {
    width: 100%;
    height: 48px;
    padding: 0 20px;
    margin-top: 12px;
    font-size: 19px;
  }
  .own {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px 14px;
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid var(--line-strong);
  }
  .connect,
  .wallets button {
    height: 44px;
    padding: 0 14px;
    border: 1px solid rgb(var(--ink-rgb) / 0.4);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: 600 15px var(--font-sans);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 150ms var(--ease);
  }
  /* As wide as its longest label, so the text beside it stays put while connecting. */
  .connect {
    min-width: 138px;
  }
  .connect:disabled,
  .wallets button:disabled,
  .link:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .connect-status {
    font-size: 13px;
    line-height: 1.45;
    color: var(--on-hero-2);
  }
  .connect-status p {
    margin: 0;
  }
  .connect-status .error {
    color: var(--ink);
  }
  .connect-status:has(.wallets) {
    grid-column: 1 / -1;
  }
  .wallets {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .wallets button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  @media (hover: hover) and (pointer: fine) {
    .close:hover {
      color: var(--ink);
    }
    .connect:hover:not(:disabled),
    .wallets button:hover:not(:disabled) {
      background: rgb(var(--ink-rgb) / 0.12);
    }
  }
  @media ${NARROW} {
    position: fixed;
    left: 0;
    right: 0;
    bottom: var(--covered, 0px);
    width: auto;
    max-height: calc(var(--visible, 100dvh) - 12px);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 20px max(20px, env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom))
      max(20px, env(safe-area-inset-left));
    border-width: 1px 0 0;
    box-shadow: none;
    animation: ${slideUp} 260ms var(--ease-enter);
    /* Below 16px, iOS zooms the page when the field is focused. */
    input,
    input::placeholder {
      font-size: 16px;
    }
  }
`;
