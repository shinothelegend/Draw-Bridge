import { Address } from "./ui";
import type { SendState } from "./use-send";

export function SendStatus({ state, done, cluster }: { state: SendState; done: string; cluster: string }) {
  return (
    <p aria-live="polite" className="min-h-6 text-[0.8125rem]">
      {state.kind === "busy" && <span className="text-bone-2">Waiting for confirmation</span>}
      {state.kind === "error" && <span className="text-raised">{state.line}</span>}
      {state.kind === "done" && (
        <span className="text-open">
          {done} <Address value={state.signature} cluster={cluster} kind="tx" />
        </span>
      )}
    </p>
  );
}
