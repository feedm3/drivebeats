import { AppPageClient } from "@/components/app-page-client";
import { getAppRenderSession } from "@/lib/server-auth";

export default async function AppPage() {
  const session = await getAppRenderSession();

  return <AppPageClient hasServerSession={!!session} />;
}
