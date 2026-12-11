import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Inter_Tight } from "next/font/google";
import type { ReactNode } from "react";
import StyledComponentsRegistry from "./registry";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const display = Inter_Tight({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-inter-tight", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Hidden Slippage: execution-quality report for Solana wallets",
  description:
    "Paste a Solana wallet and see what its swaps really cost: each fill compared to the market price at that moment, from CoinGecko onchain data.",
};

export const viewport: Viewport = { themeColor: "#2214d8" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body>
        <StyledComponentsRegistry>{children}</StyledComponentsRegistry>
      </body>
    </html>
  );
}
