import { isDashboardAuthenticated } from "@/lib/auth";
import DashboardClient from "@/components/DashboardClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const authenticated = await isDashboardAuthenticated();
  return <DashboardClient initialAuthenticated={authenticated} />;
}
