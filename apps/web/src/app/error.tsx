"use client";

import { Failure } from "@/components/failure";

export default function PageError({ reset }: { reset: () => void }) {
  return <Failure line="This page could not read its source." retry={reset} />;
}
