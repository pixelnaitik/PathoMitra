import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SaveBar } from './Actions';
import { PageActionsContext } from './page-actions-context';

afterEach(cleanup);

describe('SaveBar', () => {
  it('only opens the action bar for an edited form', () => {
    const slot = document.createElement('div');
    const save = vi.fn();
    const view = render(
      <PageActionsContext.Provider value={slot}>
        <SaveBar dirty={false} saving={false} onSave={save} />
      </PageActionsContext.Provider>,
    );

    expect(within(slot).queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(view.container).toBeEmptyDOMElement();

    view.rerender(
      <PageActionsContext.Provider value={slot}>
        <SaveBar dirty saving={false} onSave={save} />
      </PageActionsContext.Provider>,
    );

    const button = within(slot).getByRole('button', { name: 'Save changes' });
    expect(within(slot).getByRole('status')).toHaveTextContent('Unsaved changes');
    fireEvent.click(button);
    expect(save).toHaveBeenCalledOnce();

    view.rerender(
      <PageActionsContext.Provider value={slot}>
        <SaveBar dirty={false} saving={false} onSave={save} />
      </PageActionsContext.Provider>,
    );

    expect(within(slot).queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('renders inline if the page has no footer slot', () => {
    render(<SaveBar dirty saving onSave={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Saving');
  });
});
