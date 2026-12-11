import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export function Footer() {
  return (
    <footer className="border-t border-border/50 px-4 py-6 text-center text-sm text-muted-foreground">
      {/* Wraps rather than squashing the three links into slivers at 320-390px. */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <Link
          href="/privacy-policy"
          className="inline-flex min-h-11 items-center hover:underline"
        >
          Privacy Policy
        </Link>
        <Link
          href="/imprint"
          className="inline-flex min-h-11 items-center hover:underline"
        >
          Imprint
        </Link>
        <a
          href="https://www.dietenberger.me/"
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center hover:underline"
        >
          Made by Fabian Dietenberger
        </a>
      </div>
      <div className="mt-4 flex justify-center">
        <ThemeToggle />
      </div>
    </footer>
  );
}
