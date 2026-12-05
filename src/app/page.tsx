import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";

export default async function HomePage() {
  // Never let a DB blip on `/` become the Next.js digest error page.
  const user = await getSessionUser().catch(() => null);
  // Public buyers land on the shop; signed-in farmers go to ops.
  redirect(user ? "/dashboard" : "/shop");
}
