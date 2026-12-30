export const WORKSPACE_NAVIGATION = 'pathomitra:workspace-navigation';

export function requestWorkspaceNavigation(proceed: () => void): boolean {
  const allowed = window.dispatchEvent(new CustomEvent(WORKSPACE_NAVIGATION, {
    cancelable: true,
    detail: proceed,
  }));
  if (allowed) proceed();
  return allowed;
}
