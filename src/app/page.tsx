import { App } from "@/components/App";

export default async function Page({ searchParams }: { searchParams: Promise<{ wallet?: string; demo?: string }> }) {
  const { wallet, demo } = await searchParams;
  return <App initialWallet={typeof wallet === "string" ? wallet : ""} demo={demo === "1"} />;
}
