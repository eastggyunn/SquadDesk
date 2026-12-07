"use client";

import type { ComponentPropsWithoutRef, ElementType } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

/** 태그에 클래스를 입힌 렌더러. react-markdown이 넘기는 node는 DOM에 흘리지 않는다. */
function styled<T extends ElementType>(Tag: T, className: string) {
  function Styled({ node: _node, className: extra, ...props }: ComponentPropsWithoutRef<T> & ExtraProps) {
    const Component = Tag as ElementType;
    return <Component className={extra ? `${className} ${extra}` : className} {...props} />;
  }
  return Styled;
}

// 원문 HTML은 그리지 않는다(react-markdown 기본값) — 본문에 넣은 <script> 등이 실행되지 않는다.
const COMPONENTS: Components = {
  h1: styled("h1", "mb-3 mt-6 text-2xl font-medium tracking-[-0.01em] text-zinc-50 first:mt-0"),
  h2: styled("h2", "mb-2 mt-6 text-lg font-medium text-zinc-100 first:mt-0"),
  h3: styled("h3", "mb-2 mt-5 text-base font-medium text-zinc-100 first:mt-0"),
  p: styled("p", "my-2 leading-7 text-zinc-300"),
  // 체크박스 목록(contains-task-list)은 글머리표 없이.
  ul: styled("ul", "my-2 list-disc space-y-1 pl-5 text-zinc-300 [&.contains-task-list]:list-none [&.contains-task-list]:pl-1"),
  ol: styled("ol", "my-2 list-decimal space-y-1 pl-5 text-zinc-300"),
  li: styled("li", "leading-7"),
  input: styled("input", "mr-2 translate-y-px accent-cyan-500"),
  a: ({ node: _node, ...props }) => (
    <a className="text-cyan-400 underline underline-offset-2 hover:text-cyan-300" target="_blank" rel="noreferrer" {...props} />
  ),
  blockquote: styled("blockquote", "my-3 border-l-2 border-zinc-700 pl-4 text-zinc-400"),
  hr: styled("hr", "my-6 border-zinc-800"),
  code: styled("code", "rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[0.85em] text-zinc-200"),
  pre: styled("pre", "my-3 overflow-x-auto rounded-lg bg-zinc-950 p-4 [&_code]:bg-transparent [&_code]:p-0"),
  table: ({ node: _node, ...props }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...props} />
    </div>
  ),
  th: styled("th", "border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-left font-medium text-zinc-200"),
  td: styled("td", "border border-zinc-800 px-3 py-1.5 text-zinc-300"),
};

/** 문서 본문 미리보기 — GitHub 식 마크다운(표·체크박스·취소선). */
export function MarkdownView({ source }: { source: string }) {
  if (!source.trim()) return <p className="text-sm text-zinc-600">본문이 비어 있습니다.</p>;
  return (
    <div className="text-sm">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
