import { isWalletAdapterCompatibleStandardWallet } from "@solana/wallet-adapter-base";
import { StandardWalletAdapter } from "@solana/wallet-standard-wallet-adapter-base";
import { getWallets } from "@wallet-standard/app";

/**
 * The Solana wallet adapter, loaded as its own chunk the first time someone reaches for "Connect wallet" (never import
 * this file statically). Read-only by construction: the adapter can sign and send, but nothing outside this file gets
 * hold of it, only the address and a way to disconnect. There is no RPC connection and nothing is stored: the adapter's
 * React provider isn't used because it remembers the chosen wallet in localStorage.
 */
export interface WalletSession {
  address: string;
  disconnect: () => Promise<void>;
}

export interface WalletOption {
  name: string;
  /** Data URI supplied by the wallet. */
  icon: string;
  /** `onChange` hears later changes made in the wallet itself: another account, or null once it disconnects. */
  connect: (onChange: (address: string | null) => void) => Promise<WalletSession>;
}

/** Every installed Solana wallet that announces itself through Wallet Standard (Phantom, Solflare, Backpack…). */
export function detectWallets(): WalletOption[] {
  return getWallets()
    .get()
    .filter(isWalletAdapterCompatibleStandardWallet)
    .map((wallet) => ({
      name: wallet.name,
      icon: wallet.icon,
      connect: async (onChange) => {
        const adapter = new StandardWalletAdapter({ wallet });
        try {
          await adapter.connect();
          if (!adapter.publicKey) throw new Error("The wallet shared no account");
        } catch (error) {
          adapter.destroy();
          throw error;
        }
        adapter.on("connect", (key) => onChange(key.toBase58()));
        adapter.on("disconnect", () => {
          adapter.destroy();
          onChange(null);
        });
        return {
          address: adapter.publicKey.toBase58(),
          disconnect: async () => {
            adapter.removeAllListeners();
            await adapter.disconnect();
            adapter.destroy();
          },
        };
      },
    }));
}
