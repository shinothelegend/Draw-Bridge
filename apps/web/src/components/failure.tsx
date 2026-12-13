"use client";

export function Failure({ line, retry }: { line: string; retry: () => void }) {
  return (
    <div role="alert" className="plate flex flex-wrap items-center gap-3 border-raised/50 p-3">
      <p className="text-bone-2">{line}</p>
      <button type="button" className="btn ml-auto" onClick={retry}>
        Retry
      </button>
    </div>
  );
}
