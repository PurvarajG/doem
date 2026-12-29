import type { ReactNode } from "react";
import Caption from "@/components/ui/Caption";

/**
 * Kpi: one tile of a KPI row. The grid is the caller's job.
 * Formats nothing: callers pass formatted strings (durations as 1h 30m).
 *
 * In a short window (the `short:` variant, under 920px tall) the tile folds:
 * label and value share a line and there is no visual, so the page's list
 * starts higher. A tile at least 24rem wide (`@sm:`) takes the foot onto that
 * line too; a narrower one keeps it below, where nothing has to be cut.
 *
 * When room runs out the value is the last thing to give: the visual shrinks,
 * the value drops under its label, and the foot's label is cut before its number.
 */
export interface KpiProps {
  label: string;
  value: ReactNode;
  unit?: ReactNode;
  /** Right-hand visual, e.g. a Spark. */
  visual?: ReactNode;
  foot?: { label: ReactNode; value: ReactNode; tone?: "neutral" | "up" };
  className?: string;
  as?: "div" | "section" | "li";
}

export default function Kpi({
  label,
  value,
  unit,
  visual,
  foot,
  className,
  as = "div",
}: KpiProps) {
  const Tag = as;
  const classes = [
    "@container overflow-hidden rounded-kpi bg-surface ring-1 ring-line short:flex short:flex-wrap short:content-between short:items-center",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag data-part="kpi" className={classes}>
      <div className="flex items-end justify-between gap-2 p-4 short:py-3">
        <dl className="m-0 shrink-0 short:flex short:shrink short:flex-wrap short:items-baseline short:gap-x-3 short:gap-y-1">
          <Caption as="dt">{label}</Caption>
          <dd className="m-0 mt-2 short:mt-0 font-mono text-kpi font-medium leading-none text-ink">
            {value}
            {unit ? (
              <small className="ml-1 font-sans text-secondary font-normal tracking-normal text-ink-3">
                {unit}
              </small>
            ) : null}
          </dd>
        </dl>
        {visual ? <div className="min-w-0 overflow-hidden short:hidden">{visual}</div> : null}
      </div>
      {foot ? (
        <div
          data-testid="kpi-foot"
          className="flex w-full justify-between gap-1.5 bg-sunk px-4 py-2 text-meta text-ink-3 short:py-1 short:@sm:w-auto short:@sm:min-w-0 short:@sm:flex-1 short:@sm:justify-end short:@sm:bg-transparent short:@sm:py-0 short:@sm:pl-0"
        >
          <span className="min-w-0 truncate">{foot.label}</span>
          <span
            className={
              foot.tone === "up"
                ? "shrink-0 font-medium text-ok"
                : "shrink-0 font-medium text-ink-2"
            }
          >
            {foot.value}
          </span>
        </div>
      ) : null}
    </Tag>
  );
}
