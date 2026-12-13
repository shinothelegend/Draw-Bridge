"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Accent } from "./accent";
import { Pop } from "./pop";

/** What a depositor should know first. Each answer is a rule the programs hold (docs/INVARIANTS.md). */
const ANSWERS = [
  ["What if readings stop?", "The vault only reduces: no buys and no new deposits until a fresh signed reading lands."],
  ["What do I get back?", "What the holdings would fetch if sold, so the people who stay lose nothing to your exit."],
  ["What if cash runs short?", "Everyone in the epoch is filled by the same share, and the rest rolls to the next one."],
  ["Can the limits be loosened?", "Only after a timelock. Tightening a limit applies at once."],
] as const;

export function Shore() {
  // Said once, on the home page; elsewhere the water is left to the island and Pip.
  if (usePathname() !== "/") return <div className="shore-empty" />;
  return (
    <div className="shore">
      <Pop className="w-full">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl">
            Before you <Accent>deposit</Accent>
          </h2>
          <Link className="link text-lg" href="/methodology">
            How it is measured
          </Link>
        </div>
        <dl className="grid gap-4 md:grid-cols-2">
          {ANSWERS.map(([question, answer]) => (
            <div key={question} className="plate p-5">
              <dt className="font-display text-lg font-bold">{question}</dt>
              <dd className="mt-1.5 text-base text-ink-2">{answer}</dd>
            </div>
          ))}
        </dl>
      </Pop>
    </div>
  );
}
