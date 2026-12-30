import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { cn } from '../../lib/utils';

import { PageActionsContext } from './page-actions-context';

export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('ui-form-actions', className)}>{children}</div>;
}

export function SaveBar({
  dirty,
  saving,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  const slot = useContext(PageActionsContext);
  if (!dirty && !saving) return null;

  const bar = (
    <div className="ui-save-bar" role="group" aria-label="Settings actions">
      <div className="ui-save-bar-inner">
        <span className="text-sm text-on-surface-variant" role="status">
          {saving ? 'Saving…' : 'Unsaved changes'}
        </span>
        <Button className="ui-save-button" loading={saving} disabled={!dirty} onClick={onSave}>
          Save changes
        </Button>
      </div>
    </div>
  );
  return slot ? createPortal(bar, slot) : bar;
}
