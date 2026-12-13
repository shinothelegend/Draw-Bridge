import { tokenDetail } from "@/lib/server/data";
import { isAddress, respond } from "@/lib/server/respond";

export async function GET(_: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  return respond(async () => (isAddress(mint) ? tokenDetail(mint) : null), 15);
}
