import type { Metadata } from "next";
import { Suspense } from "react";
import Today from "@/components/Today";

// Absolute: the root layout's title template skips the page beside it.
export const metadata: Metadata = { title: { absolute: "Today · Doem" } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Today />
    </Suspense>
  );
}
