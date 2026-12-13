import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const A = "Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK";
const B = "So11111111111111111111111111111111111111112";

/** A Wallet Standard wallet that records which of its features were called. */
function fakeWallet({ solana = true, reject = false } = {}) {
  const calls: string[] = [];
  const listeners = new Set<(p: object) => void>();
  const sign = (name: string) => async () => {
    calls.push(name);
    throw new Error("must never be called");
  };
  const account = (address: string) => ({
    address,
    publicKey: new Uint8Array(32),
    chains: ["solana:mainnet"],
    features: ["solana:signTransaction", "solana:signMessage"],
  });
  const wallet = {
    version: "1.0.0",
    name: solana ? "Fake" : "Other chain",
    icon: "data:image/svg+xml,",
    chains: ["solana:mainnet"],
    accounts: [] as ReturnType<typeof account>[],
    features: {
      "standard:connect": {
        connect: async () => {
          calls.push("connect");
          if (reject) throw new Error("User rejected");
          wallet.accounts = [account(A)];
          return { accounts: wallet.accounts };
        },
      },
      "standard:disconnect": { disconnect: async () => void calls.push("disconnect") },
      "standard:events": {
        on: (_: string, fn: (p: object) => void) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
      ...(solana && {
        "solana:signTransaction": { supportedTransactionVersions: ["legacy", 0], signTransaction: sign("signTransaction") },
        "solana:signMessage": { signMessage: sign("signMessage") },
        "solana:signIn": { signIn: sign("signIn") },
      }),
    },
  };
  const switchTo = (address: string | null) => {
    wallet.accounts = address ? [account(address)] : [];
    for (const fn of [...listeners]) fn({ accounts: wallet.accounts });
  };
  return { wallet, calls, listeners, switchTo };
}

/** Wallet Standard keeps one registry per page, so the tests share a window and unregister their wallets. */
vi.stubGlobal("window", new EventTarget());
vi.stubGlobal("document", {});
let unregister = () => {};
afterEach(() => unregister());
afterAll(() => vi.unstubAllGlobals());

async function setup(...wallets: object[]) {
  const { detectWallets } = await import("./connector");
  detectWallets(); // the page is listening before the wallets announce themselves
  const event = Object.assign(new Event("wallet-standard:register-wallet"), {
    detail: ({ register }: { register: (...w: object[]) => () => void }) => {
      unregister = register(...wallets);
    },
  });
  window.dispatchEvent(event);
  return detectWallets();
}

describe("wallet connector", () => {
  it("finds nothing when no wallet is installed", async () => {
    expect(await setup()).toEqual([]);
  });

  it("lists only wallets that support Solana", async () => {
    const found = await setup(fakeWallet().wallet, fakeWallet({ solana: false }).wallet);
    expect(found.map((w) => w.name)).toEqual(["Fake"]);
  });

  it("connects and disconnects without calling any signing feature", async () => {
    const fake = fakeWallet();
    const option = (await setup(fake.wallet))[0]!;
    const session = await option.connect(() => {});
    expect(session.address).toBe(A);
    expect(Object.keys(session).sort()).toEqual(["address", "disconnect"]);
    await session.disconnect();
    expect(fake.calls).toEqual(["connect", "disconnect"]);
    expect(fake.listeners.size).toBe(0);
  });

  it("reports account switches and disconnects made in the wallet", async () => {
    const fake = fakeWallet();
    const option = (await setup(fake.wallet))[0]!;
    const onChange = vi.fn();
    await option.connect(onChange);
    expect(onChange).not.toHaveBeenCalled();
    fake.switchTo(B);
    expect(onChange).toHaveBeenLastCalledWith(B);
    fake.switchTo(null);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("rejects when the visitor declines, leaving no listeners behind", async () => {
    const fake = fakeWallet({ reject: true });
    const option = (await setup(fake.wallet))[0]!;
    await expect(option.connect(() => {})).rejects.toThrow();
    expect(fake.listeners.size).toBe(0);
  });
});
