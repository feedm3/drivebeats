"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useTheme } from "@/components/theme-provider";

const themes = ["system", "light", "dark"] as const;

const options: {
  value: (typeof themes)[number];
  icon: typeof Sun;
  label: string;
}[] = [
  { value: "system", icon: Monitor, label: "System" },
  { value: "light", icon: Sun, label: "Light" },
  { value: "dark", icon: Moon, label: "Dark" },
];

interface ThemeToggleProps {
  size?: "default" | "menu";
}

export function ThemeToggle({ size = "default" }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Placeholder must track the coarse-pointer sizes below or the layout jumps
  // on hydration.
  if (!mounted) {
    return (
      <div
        className={
          size === "menu"
            ? "h-9 w-[108px] pointer-coarse:h-13 pointer-coarse:w-[148px]"
            : "h-[50px] w-64"
        }
      />
    );
  }

  const shellClass =
    size === "menu"
      ? "inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/70 p-1 shadow-xs backdrop-blur-sm"
      : "inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-background/70 p-0.5 shadow-xs backdrop-blur-sm";

  const buttonClass =
    size === "menu"
      ? "p-1.5 pointer-coarse:p-3.5"
      : "min-h-11 gap-1.5 px-3 text-sm font-medium";

  return (
    <div className={shellClass}>
      {options.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          type="button"
          title={size === "menu" ? label : undefined}
          aria-label={label}
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className={`inline-flex items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-ring ${buttonClass} ${
            theme === value
              ? "bg-primary/12 text-primary shadow-sm"
              : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
          }`}
        >
          <Icon aria-hidden="true" className="size-4" />
          {size === "default" && label}
        </button>
      ))}
    </div>
  );
}
