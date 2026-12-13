"use client";
import { useEffect, useRef } from "react";
import { short } from "@/lib/format";
import type { WalletConnect } from "./useWalletConnect";

/** Sits in the wallet form's input row (styled by Form in App.tsx). */
export function ConnectButton({
  wallet,
  disabled,
  onStart,
}: {
  wallet: WalletConnect;
  disabled: boolean;
  onStart: () => void;
}) {
  const { phase } = wallet;
  if (phase.kind === "connected")
    return (
      <button type="button" className="connect" onClick={wallet.disconnect}>
        Disconnect
      </button>
    );
  return (
    <button
      type="button"
      className="connect"
      onClick={() => {
        onStart();
        void wallet.connect();
      }}
      onPointerEnter={wallet.preload}
      onFocus={wallet.preload}
      disabled={disabled}
    >
      {phase.kind === "connecting" ? "Connecting…" : "Connect wallet"}
    </button>
  );
}

/** The line under the input row: what connecting does, the wallet choice, or why it didn't work. */
export function ConnectStatus({
  wallet,
  active,
  disabled,
  onAnalyze,
}: {
  wallet: WalletConnect;
  /** Wallet of the report on screen. */
  active: string;
  disabled: boolean;
  onAnalyze: (address: string) => void;
}) {
  const { phase } = wallet;
  const box = useRef<HTMLDivElement>(null);
  const answer = phase.kind === "note" || phase.kind === "choose";
  /** On a phone the button often sits at the bottom of the screen, which would leave the answer to a tap below it. */
  useEffect(() => {
    if (answer) box.current?.scrollIntoView({ block: "nearest" });
  }, [answer]);

  return (
    <div className="connect-status" ref={box}>
      <p className="error" aria-live="polite">
        {phase.kind === "note" ? phase.message : null}
      </p>
      {(phase.kind === "idle" || phase.kind === "connecting") && (
        <p>Connecting is read-only: it shares your address and never asks for a signature.</p>
      )}
      {phase.kind === "choose" && (
        <div className="wallets" role="group" aria-label="Choose a wallet">
          {phase.wallets.map((w, i) => (
            <button key={i} type="button" onClick={() => void wallet.choose(w)} disabled={disabled}>
              <img src={w.icon} alt="" width={20} height={20} />
              {w.name}
            </button>
          ))}
        </div>
      )}
      {phase.kind === "connected" && (
        <p>
          {phase.name} connected: <span className="mono">{short(phase.address)}</span>
          {phase.address !== active && (
            <>
              {" · "}
              <button type="button" className="link" onClick={() => onAnalyze(phase.address)} disabled={disabled}>
                Analyze this wallet
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
