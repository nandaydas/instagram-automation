import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-white/[0.08] bg-white/[0.06] text-zinc-300',
        outline: 'text-foreground border-border',
        live: 'border-transparent bg-rose-600 text-white font-semibold tracking-wider uppercase',
        violet:
          'border-violet-500/25 bg-violet-500/15 text-violet-300',
        success:
          'border-emerald-500/25 bg-emerald-500/15 text-emerald-300',
        warning:
          'border-amber-500/25 bg-amber-500/15 text-amber-300',
        destructive:
          'border-rose-500/30 bg-rose-500/15 text-rose-300',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}
