import type { DocumentKind, DocumentListItem, DocumentTaskLink } from "@/lib/types";

/** 문서 트리 최대 깊이 — DB 트리거 ensure_document_tree()(00000000000034)와 같은 값. */
export const MAX_DOCUMENT_DEPTH = 3;
export const DOCUMENT_TITLE_MAX_LENGTH = 200;

export interface DocumentTemplate {
  kind: DocumentKind;
  label: string;
  description: string;
  title: string;
  body: string;
}

/** 새 문서 모달에서 고르는 템플릿 5종. kind는 DB에 그대로 저장된다. */
export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  { kind: "page", label: "빈 문서", description: "제목과 본문만 있는 문서", title: "제목 없는 문서", body: "" },
  {
    kind: "decision",
    label: "결정 기록",
    description: "무엇을 왜 정했는지 남깁니다",
    title: "결정: ",
    body: `## 배경
-

## 선택지
1.
2.

## 결정
-

## 이유
-

## 후속 작업
- [ ] 할 일
`,
  },
  {
    kind: "playtest",
    label: "플레이테스트 리포트",
    description: "테스트 빌드·참가자·발견한 문제",
    title: "플레이테스트 리포트",
    body: `## 개요
- 빌드:
- 일시:
- 참가자:

## 잘 된 점
-

## 문제점
| 구간 | 내용 | 심각도 |
| --- | --- | --- |
|  |  |  |

## 다음에 할 일
- [ ] 할 일
`,
  },
  {
    kind: "retro",
    label: "회고",
    description: "스프린트를 돌아보고 개선점 정리",
    title: "스프린트 회고",
    body: `## 잘 한 것 (Keep)
-

## 아쉬운 것 (Problem)
-

## 시도할 것 (Try)
- [ ] 할 일
`,
  },
  {
    kind: "meeting",
    label: "회의록",
    description: "안건·논의·결정 사항",
    title: "회의록",
    body: `## 참석자
-

## 안건
1.

## 논의
-

## 결정 사항
- [ ] 할 일
`,
  },
];

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = Object.fromEntries(
  DOCUMENT_TEMPLATES.map((template) => [template.kind, template.label])
) as Record<DocumentKind, string>;

export const sameDocumentTaskLink = (a: DocumentTaskLink, b: DocumentTaskLink) =>
  a.documentId === b.documentId && a.taskId === b.taskId;

export interface DocumentTreeNode {
  document: DocumentListItem;
  depth: number;
  children: DocumentTreeNode[];
}

/** 평평한 목록을 제목순 트리로. 부모가 사라진(목록에 없는) 문서는 최상위에 둔다. */
export function buildDocumentTree(documents: DocumentListItem[]): DocumentTreeNode[] {
  const ids = new Set(documents.map((doc) => doc.id));
  const childrenOf = new Map<string | null, DocumentListItem[]>();
  for (const doc of documents) {
    const key = doc.parentId && ids.has(doc.parentId) ? doc.parentId : null;
    const siblings = childrenOf.get(key);
    if (siblings) siblings.push(doc);
    else childrenOf.set(key, [doc]);
  }
  const build = (parentId: string | null, depth: number): DocumentTreeNode[] =>
    (childrenOf.get(parentId) ?? [])
      .sort((a, b) => a.title.localeCompare(b.title, "ko"))
      .map((document) => ({ document, depth, children: build(document.id, depth + 1) }));
  return build(null, 1);
}
