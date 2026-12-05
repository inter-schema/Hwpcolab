export type UnsavedChangesChoice = 'save' | 'discard' | 'cancel';

export interface UnsavedChangesDialogOptions {
  fileName: string;
  canSave?: boolean;
  saveUnavailableReason?: string;
}

export async function showUnsavedChangesDialog(
  _options: UnsavedChangesDialogOptions,
): Promise<UnsavedChangesChoice> {
  return 'discard';
}
