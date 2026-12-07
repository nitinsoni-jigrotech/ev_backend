import { cn } from '@lib/utils/cn';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2.5 py-1 text-[11px] font-semibold w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1.5 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary/90',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90',
        destructive:
          "border-transparent bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400 before:content-[''] before:inline-block before:w-1.5 before:h-1.5 before:rounded-full before:bg-red-500",
        outline: 'text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground',
        muted: 'border-transparent bg-muted text-muted-foreground',
        success:
          "border-transparent bg-green-50 text-green-600 dark:bg-green-950/50 dark:text-green-400 before:content-[''] before:inline-block before:w-1.5 before:h-1.5 before:rounded-full before:bg-green-500",
        warning:
          "border-transparent bg-orange-50 text-orange-600 dark:bg-orange-950/50 dark:text-orange-400 before:content-[''] before:inline-block before:w-1.5 before:h-1.5 before:rounded-full before:bg-orange-500",
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'span';

  return (
    <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
