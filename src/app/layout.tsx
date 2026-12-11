import type { Metadata } from "next";
import type { ReactNode } from "react";
import StyledComponentsRegistry from "./registry";

export const metadata: Metadata = {
  title: "Hidden Slippage: execution-quality report for Solana wallets",
  description:
    "Paste a Solana wallet and see what its swaps really cost: each fill compared to the market price at that moment, from CoinGecko onchain data.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#0b0b0b",
          color: "#efefef",
          fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        <StyledComponentsRegistry>{children}</StyledComponentsRegistry>
      </body>
    </html>
  );
}
