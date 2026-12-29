import type { Metadata } from "next";

export const metadata: Metadata = { title: "Next 7 days" };

/** The page is a client component, which can't export metadata, so its title sits here. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
