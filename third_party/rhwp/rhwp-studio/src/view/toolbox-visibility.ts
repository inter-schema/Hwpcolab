export interface ToolboxVisibilityState {
  basic: boolean;
  format: boolean;
}

export function applyToolboxVisibility(
  doc: Document,
  state: ToolboxVisibilityState,
): void {
  const iconTb = doc.getElementById('icon-toolbar');
  if (iconTb) {
    iconTb.style.display = state.basic ? '' : 'none';
  }
  const styleBar = doc.getElementById('style-bar');
  if (styleBar) {
    styleBar.style.display = state.format ? '' : 'none';
  }
  doc.querySelectorAll('[data-cmd="view:toolbox-basic"]').forEach((el) => {
    el.classList.toggle('active', state.basic);
  });
  doc.querySelectorAll('[data-cmd="view:toolbox-format"]').forEach((el) => {
    el.classList.toggle('active', state.format);
  });
}
