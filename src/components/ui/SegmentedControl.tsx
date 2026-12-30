/**
 * iOS-style segmented control with a static selection indicator.
 * Used for tab pairs (Print/Share), filter modes, page tabs, etc.
 */
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { hapticSelection } from '../../lib/haptics';

export interface SegmentItem<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  items: SegmentItem<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Must be unique per screen — keys the shared layout indicator. */
  id: string;
  size?: 'sm' | 'md';
  className?: string;
  'aria-label'?: string;
}

export function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  id,
  size = 'md',
  className,
  ...aria
}: SegmentedControlProps<T>) {
  return (
    <div
      id={id}
      role="group"
      aria-label={aria['aria-label'] ?? 'View options'}
      className={cn(
        'ui-segments',
        className,
      )}
    >
      {items.map(item => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              // Only tick when the selection actually moves, not on re-taps.
              if (!active) hapticSelection();
              onChange(item.value);
            }}
            className={cn(
              'ui-control flex min-w-0 flex-1 items-center justify-center gap-1.5 font-semibold',
              size === 'sm' ? 'h-9 px-2 text-xs' : 'h-10 px-3 text-sm',
              active ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
