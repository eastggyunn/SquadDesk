import { AuthPageBoundary } from "@/components/providers/current-user-provider";
import { CenteredBrandShell } from "@/components/layout/centered-brand-shell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <CenteredBrandShell>
      <AuthPageBoundary />
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900 p-6">{children}</div>
    </CenteredBrandShell>
  );
}
