export interface ToastOptions {
  message: string;
  durationMs?: number;
  type?: 'info' | 'warning' | 'error' | 'success';
  actionLabel?: string;
  confirmLabel?: string;
  onAction?: () => void;
  [key: string]: unknown;
}

export function showToast(options: ToastOptions | string): void {
  if (typeof document === 'undefined') return;
  const opts: ToastOptions =
    typeof options === 'string' ? { message: options } : options;
  const sbMsg = document.getElementById('sb-message');
  if (sbMsg) {
    sbMsg.textContent = opts.message;
  }
}
