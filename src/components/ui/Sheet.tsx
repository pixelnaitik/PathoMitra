/**
 * <Sheet> — the app's only modal.
 * Mobile: draggable-looking bottom sheet with grab handle over a blurred scrim;
 * pulling the header/handle down past a threshold dismisses it.
 * Desktop: centered dialog. Escape + scrim click close it; scroll is locked.
 * Focus moves in on open, is trapped while open, and returns to the trigger on
 * close — without it, Tab walks straight out of the dialog into the page behind.
 * While open, `#main-content` is marked `inert`, so the page behind is out of the
 * accessibility tree too, not just out of the tab order.
 *
 * Replaces the hand-rolled `fixed inset-0 flex items-end sm:items-center`
 * markup that every dashboard page used to duplicate.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { DURATION, EASE, SPRING } from '../../lib/motion';
import { BACK_PRIORITY, useBackHandler } from '../../lib/back-button';
import { Button, IconButton } from './Button';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Sticky footer area (actions). */
  footer?: ReactNode;
  /** Max width of the desktop dialog. */
  width?: 'sm' | 'md' | 'lg' | 'xl';
  /** Set for destructive/confirm sheets that shouldn't close on scrim click. */
  dismissible?: boolean;
  className?: string;
}

const WIDTHS = {
  sm: 'fold:max-w-sm',
  md: 'fold:max-w-md',
  lg: 'fold:max-w-2xl',
  xl: 'fold:max-w-4xl',
} as const;

/** Focusable, non-disabled descendants that are actually rendered. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Entrance rides the soft sheet spring; dismissal is a timed fade, not that
// spring played backwards, so the panel and the scrim leave together.
const PANEL_EXIT = {
  y: 40,
  opacity: 0,
  scale: 0.985,
  transition: { duration: DURATION.fast, ease: EASE.out },
};

function tabbableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    element =>
      element.offsetWidth > 0 || element.offsetHeight > 0 || element === document.activeElement,
  );
}

/**
 * How many sheets are open right now.
 *
 * `inert` is a property, not a stack: two sheets open at once (the doctor detail
 * sheet opening the statement sheet over it) must not have the second one's
 * cleanup re-enable the page while the first is still up. Hence a counter rather
 * than a per-instance flag.
 */
let openSheets = 0;

/**
 * Put the page behind an open dialog out of the accessibility tree.
 *
 * `aria-modal` already tells a screen reader to stay inside the dialog, and the
 * Tab trap above enforces it for the keyboard — but neither removes the content
 * underneath from the reading order, so a Narrator user travelling by caret or
 * by list can still read a patient record sitting behind the sheet. `inert` does
 * remove it, from focus, interaction and the a11y tree at once.
 *
 * `#main-content` (DashboardLayout) is the target rather than `#root`: the root
 * also holds the header, the toast live regions and the nav rail, and muting those
 * while a dialog is open would break the announcements the sheet itself causes.
 * The sheet is portalled onto `document.body`, so it is never inside this subtree.
 */
function setBackgroundInert(inert: boolean): void {
  const background = document.getElementById('main-content');
  if (!background) return;
  if (inert) background.setAttribute('inert', '');
  else background.removeAttribute('inert');
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'md',
  dismissible = true,
  className,
}: SheetProps) {
  // The pull-down gesture is mobile-only — on desktop the dialog is centered.
  const [canDrag, setCanDrag] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  /** What had focus before the dialog opened — where Tab must land afterwards. */
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    // The shell's own `fold:` edge (src/index.css): 600px wide AND 480px tall.
    // This used to be `max-width: 639px` while the panel below switched on `sm:`
    // (640px) — two different answers to one question, so in the 600-639px band
    // the sheet was a centred dialog that could also be dragged away, and a
    // landscape phone (wide but ~360px tall) got neither behaviour cleanly.
    const mq = window.matchMedia('(max-width: 599px), (max-height: 479px)');
    const update = () => setCanDrag(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!open) return;
    openSheets += 1;
    setBackgroundInert(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      openSheets = Math.max(0, openSheets - 1);
      if (openSheets === 0) setBackgroundInert(false);
    };
  }, [open, onClose, dismissible]);

  // Android Back dismisses the front-most sheet. A sheet that declared itself
  // non-dismissible keeps the press without closing — letting the route pop
  // underneath an open modal would strand it, and the whole point of that flag
  // is that there is no safe way out of this sheet yet.
  useBackHandler(
    useCallback(() => {
      if (!open) return false;
      if (dismissible) onClose();
      return true;
    }, [open, dismissible, onClose]),
    open,
    BACK_PRIORITY.OVERLAY,
  );

  // Move focus in on open and hand it back on close. The dialog paints on the
  // next frame (AnimatePresence), so the initial focus is deferred one frame.
  useEffect(() => {
    if (!open) return;
    returnFocusTo.current = (document.activeElement as HTMLElement | null) ?? null;
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      (tabbableWithin(panel)[0] ?? panel).focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      returnFocusTo.current?.focus?.({ preventScroll: true });
    };
  }, [open]);

  /** Keep Tab/Shift+Tab inside the dialog while it is open. */
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = tabbableWithin(panel);
    if (items.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (typeof document === 'undefined') return null;

  const draggable = canDrag && dismissible;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className={cn(
            'fixed inset-0 z-50 flex items-end justify-center',
            // The panel is full-bleed to the viewport edge on a phone, so the
            // display cutout has to be paid for here. Padding the overlay (not
            // the panel) keeps the scrim full-bleed behind it: an absolutely
            // positioned `inset-0` child resolves against the padding box.
            'pl-[var(--safe-left)] pr-[var(--safe-right)]',
            'fold:items-center fold:py-6 fold:pl-[calc(1.5rem_+_var(--safe-left))] fold:pr-[calc(1.5rem_+_var(--safe-right))]',
          )}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: DURATION.fast, ease: EASE.out }}
        >
          {/* Scrim — frosted, Apple-style */}
          <motion.div
            aria-hidden="true"
            className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-[6px]"
            onClick={() => dismissible && onClose()}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={description ? `${titleId}-desc` : undefined}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            initial={{ y: 40, opacity: 0, scale: 0.985 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={PANEL_EXIT}
            transition={SPRING.sheet}
            className={cn(
              // `overlay-max-h [--dvh-max:92]` = `92vh` upgraded to `92dvh` only
              // where the unit parses (src/index.css) — a bare `92dvh` is dropped
              // on a WebView predating it, which let a long report table grow past
              // the top of the screen.
              'ui-sheet relative flex overlay-max-h [--dvh-max:92] w-full flex-col overflow-hidden',
              'border border-[var(--elevated-border)] bg-surface fold:shadow-float',
              WIDTHS[width],
              className,
            )}
          >
            {/* Drag surface — grab handle + header; pull down to dismiss (mobile) */}
            <motion.div
              drag={draggable ? 'y' : false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.05, bottom: 0.5 }}
              dragMomentum={false}
              onDragEnd={(_, info) => {
                if (info.offset.y > 110 || info.velocity.y > 800) onClose();
              }}
              style={draggable ? { touchAction: 'none' } : undefined}
              className={draggable ? 'cursor-grab active:cursor-grabbing' : undefined}
            >
              <div className="flex justify-center pt-2.5 fold:hidden" aria-hidden="true">
                <span className="h-1.5 w-10 rounded-full bg-outline-variant" />
              </div>
              {(title || description) && (
                <div className="flex items-start justify-between gap-4 px-4 pb-4 pt-4 sm:px-6 fold:pt-5">
                  <div className="min-w-0">
                    {title && (
                      <h2
                        id={titleId}
                        className="truncate text-lg font-bold tracking-[-0.02em] text-on-surface"
                      >
                        {title}
                      </h2>
                    )}
                    {description && (
                      <p
                        className="mt-0.5 text-[13px] text-on-surface-variant"
                        id={`${titleId}-desc`}
                      >
                        {description}
                      </p>
                    )}
                  </div>
                  {dismissible && (
                    <IconButton label="Close" size="sm" variant="primary" onClick={onClose}>
                      <X className="h-4 w-4" />
                    </IconButton>
                  )}
                </div>
              )}
            </motion.div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-x-contain px-4 pb-4 sm:px-6">
              {children}
            </div>
            {footer && <div className="ui-sheet-footer">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Small confirm sheet used for deletes across pages. */
export function ConfirmSheet({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Delete',
  confirmVariant = 'danger',
  loading,
  reasonLabel,
  onConfirmReason,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm?: () => void;
  reasonLabel?: string;
  onConfirmReason?: (reason: string) => void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  confirmVariant?: 'brand' | 'danger';
  loading?: boolean;
}) {
  const [reason, setReason] = useState('');
  if (!open && reason) setReason('');
  const close = () => {
    setReason('');
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={title}
      width="sm"
      footer={
        <div className="ui-form-actions">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            loading={loading}
            disabled={!!onConfirmReason && !reason.trim()}
            onClick={() => {
              if (onConfirmReason) onConfirmReason(reason.trim());
              else onConfirm?.();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="pb-2 text-sm leading-relaxed text-on-surface-variant">{message}</div>
      {onConfirmReason && (
        <label className="mt-3 block text-sm font-semibold">
          {reasonLabel ?? 'Reason'}
          <textarea
            value={reason}
            onChange={event => setReason(event.target.value)}
            maxLength={500}
            rows={3}
            className="ui-field mt-2 w-full border border-outline-variant bg-surface px-3 py-2 text-on-surface"
          />
        </label>
      )}
    </Sheet>
  );
}
