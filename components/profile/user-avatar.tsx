import { getAvatarColor } from "@/lib/avatar-color";

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  /** 크기·글자 크기 클래스(예: "h-10 w-10 text-sm"). */
  className: string;
}

/** 프로필 사진이 있으면 사진, 없으면 이름 첫 글자를 색 원에 담는다. */
export function UserAvatar({ name, avatarUrl, className }: UserAvatarProps) {
  if (avatarUrl) {
    // 공개 버킷의 작은 사진이라 next/image 최적화 없이 바로 띄운다.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={avatarUrl} alt="" className={`${className} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span
      className={`${className} flex shrink-0 items-center justify-center rounded-full font-medium ${getAvatarColor(name)}`}
    >
      {name.slice(0, 1)}
    </span>
  );
}
