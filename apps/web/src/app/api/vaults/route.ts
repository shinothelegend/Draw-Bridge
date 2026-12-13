import { vaultList } from "@/lib/server/data";
import { respond } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const GET = () => respond(vaultList);
