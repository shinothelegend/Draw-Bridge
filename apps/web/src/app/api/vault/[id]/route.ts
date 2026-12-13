import { vaultList } from "@/lib/server/data";
import { respond } from "@/lib/server/respond";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(async () => (await vaultList()).vaults.find((v) => v.address === id) ?? null);
}
