import { InviteAcceptView } from "@/components/invite/invite-accept-view";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return <InviteAcceptView token={(await params).token} />;
}
