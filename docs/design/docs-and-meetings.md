# 문서·회의 기능 설계안 (Confluence·Slack 대체)

> 상태: 제안(구현 전). 근거: 「SquadDesk 사용 피드백」 통합 범위표의 Confluence·Slack 미지원 항목.
> 범위가 커서 이번 작업에서는 설계만 하고, 아래 단계별로 나눠 구현한다.

## 1. 목표와 범위

| 대체 대상 | 실제로 쓰는 기능 | SquadDesk에서 할 일 |
|---|---|---|
| Confluence | 기획서·문서 작성 | **문서** 페이지(마크다운 본문, 트리 구조) |
| Confluence | 결정 기록(템플릿·첨부) | 문서 **템플릿**: 결정 기록·플레이테스트 리포트·회고 |
| Confluence | 문서-이슈 연결 | 문서 ↔ 작업 **양방향 연결** |
| Slack | 회의록 | **회의** 문서 = 회의록 템플릿 + 결정 사항 블록 |
| Slack | 허들·음성 | 1차 범위 밖. 외부 링크(Meet·Discord) 첨부로 대신하고, 수요를 보고 2차에 검토 |

하지 않는 것(1차): 동시 편집(CRDT), 음성·화상 통화, 문서 권한을 프로젝트 멤버보다 잘게 나누기.

## 2. 데이터 모델 (마이그레이션 33번 이후 제안)

```sql
create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  parent_id   uuid references public.documents (id) on delete set null,  -- 문서 트리
  kind        text not null default 'page'
              check (kind in ('page', 'decision', 'playtest', 'retro', 'meeting')),
  title       text not null check (length(btrim(title)) > 0),
  body        text not null default '',        -- 마크다운
  author_id   uuid references public.users (id) on delete set null,
  meeting_at  timestamptz,                      -- kind = 'meeting'일 때 회의 일시
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 문서 ↔ 작업 연결(양방향 조회용). 같은 프로젝트끼리만(작업-스프린트와 같은 트리거 패턴).
create table public.document_task_links (
  document_id uuid not null references public.documents (id) on delete cascade,
  task_id     uuid not null references public.tasks (id) on delete cascade,
  primary key (document_id, task_id)
);

-- 회의에서 정한 결정 사항. 회의 문서 안의 체크 블록이자, 결정 기록 문서로 내보낼 원본.
create table public.meeting_decisions (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.documents (id) on delete cascade,
  content       text not null,
  owner_id      uuid references public.users (id) on delete set null,
  task_id       uuid references public.tasks (id) on delete set null,      -- 후속 작업으로 만든 경우
  exported_to   uuid references public.documents (id) on delete set null,  -- 결정 기록으로 보낸 경우
  created_at    timestamptz not null default now()
);
```

- RLS: 기존 업무 테이블(17번)과 같은 규칙. 읽기는 `is_project_member`, 쓰기는 `is_project_writable`.
- 첨부: 기존 `attachments`의 `target_type`에 `'document'`를 더해 재사용한다(Storage 경로·미리보기 그대로).
- 알림: 문서 본문 `@멘션`은 작업 댓글 멘션(25번)과 같은 경로로 `notifications`에 넣는다.
- 동시 편집 충돌: 저장할 때 `updated_at`을 비교하는 낙관적 잠금. 충돌하면 「다른 사람이 먼저 고쳤습니다」 안내 후 비교 화면.

## 3. 화면

1. **문서**(사이드바 새 항목 `/docs`): 왼쪽 문서 트리(ContextPanel 재사용), 가운데 마크다운 편집·미리보기 전환.
   새 문서 버튼에서 템플릿을 고른다(빈 문서·결정 기록·플레이테스트 리포트·회고·회의록).
2. **작업 서랍**: 「연결된 문서」 섹션(빌드 섹션 `task-builds-section`과 같은 모양). 문서 검색 후 연결, 클릭하면 문서로 이동.
3. **문서 화면**: 오른쪽에 「연결된 작업」 목록과 상태 배지. 문서에서 바로 작업을 만들면 자동 연결.
4. **회의**: `kind = 'meeting'` 문서. 상단에 일시·참석자, 본문 아래 「결정 사항」 블록.
   결정마다 [작업으로 만들기] / [결정 기록으로 보내기] 버튼. 보낸 결정은 결정 기록 문서에 링크와 함께 쌓인다.
5. **팀 채팅 연결**: 채팅 메시지 메뉴에 「회의록에 추가」. 고른 메시지를 회의 문서 본문에 인용 블록으로 붙인다.

## 4. 단계별 구현 순서

| 단계 | 내용 | 대략 규모 |
|---|---|---|
| 1 | `documents` 테이블 + 문서 목록·편집(마크다운, 템플릿 5종) | 마이그레이션 1, 화면 2 |
| 2 | 문서 ↔ 작업 연결(작업 서랍·문서 화면 양쪽) | 마이그레이션 1, 섹션 2 |
| 3 | 첨부·@멘션 알림 재사용 | 기존 코드 확장 |
| 4 | 회의 문서 + 결정 사항 → 작업 / 결정 기록 내보내기 | 마이그레이션 1, 화면 1 |
| 5 | 채팅 메시지 → 회의록 인용, 대시보드 「최근 문서」 위젯 | 소규모 |
| (2차) | 음성 회의 — 외부 서비스(LiveKit 등) 검토 | 별도 설계 |

## 5. 데모 모드

다른 화면처럼 Zustand 목업 스토어(`documents-store`)를 두고, 각 템플릿의 예시 문서 1개씩과 작업 연결 예시를 넣는다.

## 6. 먼저 정할 것

- 편집기: 순수 마크다운 textarea + 미리보기로 시작할지, 블록 편집기(TipTap 등)를 처음부터 쓸지. 1단계 속도는 전자가 빠르다.
- 문서 트리 깊이 제한(예: 3단계)을 둘지.
- 음성 회의를 2차에 할지, 외부 링크로 계속 대신할지.
