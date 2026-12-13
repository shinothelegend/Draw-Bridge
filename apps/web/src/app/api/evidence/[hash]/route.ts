import { evidence } from "@/lib/server/data";
import { respond } from "@/lib/server/respond";

export async function GET(_: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  // Raw inputs are only served inside their 24-hour retention window.
  return respond(async () => (/^[0-9a-f]{64}$/.test(hash) ? evidence(hash) : null), 60);
}
