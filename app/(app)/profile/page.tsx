import { ProfileView } from "@/components/profile/profile-view";
import { PageHeader } from "@/components/layout/page-header";

export default function ProfilePage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="내 프로필" description="팀원에게 보이는 내 정보와 알림을 설정하세요" />
      <ProfileView />
    </div>
  );
}
