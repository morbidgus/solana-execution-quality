import { App } from "@/components/App";

export default async function Page({ searchParams }: { searchParams: Promise<{ wallet?: string }> }) {
  const { wallet } = await searchParams;
  return <App initialWallet={typeof wallet === "string" ? wallet : ""} />;
}
