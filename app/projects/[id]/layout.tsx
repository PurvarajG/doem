import type { Metadata } from "next";

export const metadata: Metadata = { title: "Project" };

/** Shown until the project loads; the page then puts the project's name in its place. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
