import { AdminTabs } from "./admin-tabs";

export function AdminPageShell() {
  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 lg:px-8">
      <AdminTabs />
    </section>
  );
}
