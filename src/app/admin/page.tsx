import { AdminPageShell } from "./admin-page-shell";

type AdminPageProps = {
  searchParams?: Promise<{ tab?: string | string[] }>;
};

export default async function AdminPage({ searchParams }: AdminPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const rawTab = params?.tab;
  const initialTab = Array.isArray(rawTab) ? rawTab[0] : rawTab;

  return <AdminPageShell initialTab={initialTab} />;
}
