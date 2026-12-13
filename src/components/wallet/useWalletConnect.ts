"use client";
import { useRef, useState } from "react";
import type { WalletOption, WalletSession } from "./connector";

type Phase =
  | { kind: "idle" }
  | { kind: "connecting" }
  /** More than one wallet is installed. */
  | { kind: "choose"; wallets: WalletOption[] }
  | { kind: "note"; message: string }
  | { kind: "connected"; name: string; address: string };

const NO_WALLET = "No wallet found. Open this page in your wallet's in-app browser, or paste an address.";

const load = () => import("./connector");

/** State behind the "Connect wallet" button. It lives in App, so it carries over from the landing to the report. */
export function useWalletConnect(onConnect: (address: string) => void) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const session = useRef<WalletSession | null>(null);
  const attempt = useRef(0);

  /**
   * A wallet popup closed without an answer can leave its request pending forever, so the button stays usable and a
   * new click starts over. Only the latest attempt may report a failure, but whichever one is approved first counts.
   */
  const choose = async (wallet: WalletOption) => {
    const id = ++attempt.current;
    setPhase({ kind: "connecting" });
    try {
      const opened = await wallet.connect((address) => {
        if (session.current !== opened) return;
        if (address) setPhase({ kind: "connected", name: wallet.name, address });
        else {
          session.current = null;
          setPhase({ kind: "idle" });
        }
      });
      if (session.current) return;
      session.current = opened;
      setPhase({ kind: "connected", name: wallet.name, address: opened.address });
      onConnect(opened.address);
    } catch {
      if (id !== attempt.current || session.current) return;
      setPhase({ kind: "note", message: `${wallet.name} didn't connect. Try again, or paste an address.` });
    }
  };

  const connect = async () => {
    const id = ++attempt.current;
    setPhase({ kind: "connecting" });
    try {
      const { detectWallets } = await load();
      if (id !== attempt.current || session.current) return;
      const wallets = detectWallets();
      const [first, ...others] = wallets;
      if (!first) setPhase({ kind: "note", message: NO_WALLET });
      else if (others.length === 0) await choose(first);
      else setPhase({ kind: "choose", wallets });
    } catch {
      if (id !== attempt.current || session.current) return;
      setPhase({ kind: "note", message: "Couldn't load wallet support. Try again, or paste an address." });
    }
  };

  /** Resets the button only: the report and the address field stay as they are. */
  const disconnect = () => {
    const open = session.current;
    session.current = null;
    setPhase({ kind: "idle" });
    void open?.disconnect().catch(() => {});
  };

  return {
    phase,
    connect,
    choose,
    disconnect,
    /** Fetch the wallet code as soon as the pointer or focus reaches the button. */
    preload: () => void load().catch(() => {}),
    dismissNote: () => setPhase((p) => (p.kind === "note" ? { kind: "idle" } : p)),
  };
}

export type WalletConnect = ReturnType<typeof useWalletConnect>;
