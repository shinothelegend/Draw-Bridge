import { activity } from "@/lib/server/data";
import { isAddress, respond } from "@/lib/server/respond";

export async function GET(request: Request) {
  const vault = new URL(request.url).searchParams.get("vault") ?? undefined;
  return respond(() => activity(30, vault && isAddress(vault) ? vault : undefined));
}
