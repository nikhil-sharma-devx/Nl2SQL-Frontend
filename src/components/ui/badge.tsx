import * as React from "react";
import { cva, type VariantProps } from "@/lib/cva";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium transition-colors [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/10 text-primary",
        secondary: "border-transparent bg-muted text-muted-foreground",
        info: "border-info-border bg-info-bg text-info-text",
        violet: "border-violet-border bg-violet-bg text-violet-text",
        warning: "border-warning-border bg-warning-bg text-warning-text",
        success: "border-success-border bg-success-bg text-success-text",
        destructive: "border-destructive-border bg-destructive-bg text-destructive-text",
        outline: "border-border bg-transparent text-foreground/85",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge };
