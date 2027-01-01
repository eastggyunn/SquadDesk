import { ResetPassword } from "@/components/auth/password-recovery";
import { recoveryDestination } from "@/lib/supabase/redirect";

export const metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: Promise<{ redirectTo?: string }> }) {
  return <ResetPassword destination={recoveryDestination((await searchParams).redirectTo)} />;
}
