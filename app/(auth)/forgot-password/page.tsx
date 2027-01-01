import { ForgotPassword } from "@/components/auth/password-recovery";
import { recoveryDestination } from "@/lib/supabase/redirect";

export const metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: Promise<{ redirectTo?: string }> }) {
  return <ForgotPassword destination={recoveryDestination((await searchParams).redirectTo)} />;
}
