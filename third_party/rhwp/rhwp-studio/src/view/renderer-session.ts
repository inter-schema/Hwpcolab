export interface RendererBackendSelection {
  backend: 'canvas2d' | 'canvaskit';
  source: string;
}

export interface RendererModeSelection {
  mode: string;
  source: string;
}

export interface RendererPreference {
  preference: string;
  requested: string;
}

export interface RendererSessionDiagnostics {
  backend: 'canvas2d' | 'canvaskit';
  mode: string;
  profile: string;
  selectionReason: string;
  documentDigest: string;
}

export interface RendererResolveResult {
  backend: 'canvas2d' | 'canvaskit';
  diagnostics: RendererSessionDiagnostics;
}

export class RendererSession {
  public readonly backendSelection: RendererBackendSelection;
  public readonly modeSelection: RendererModeSelection;
  public readonly preference: RendererPreference;
  public readonly profile: string;
  private readonly loader?: () => Promise<unknown>;
  private documentDigest = '';

  constructor(
    backendSelection: RendererBackendSelection = { backend: 'canvas2d', source: 'default' },
    modeSelection: RendererModeSelection = { mode: 'default', source: 'default' },
    preference: RendererPreference = { preference: 'auto', requested: 'auto' },
    profile = 'screen',
    loader?: () => Promise<unknown>,
  ) {
    this.backendSelection = backendSelection;
    this.modeSelection = modeSelection;
    this.preference = preference;
    this.profile = profile;
    this.loader = loader;
  }

  public beginDocument(digest: string): void {
    this.documentDigest = digest;
  }

  public async resolve(_options?: {
    getCanvasKitDocumentPreflight?: () => unknown;
  }): Promise<RendererResolveResult> {
    if (this.backendSelection.backend === 'canvaskit' && this.loader) {
      await this.loader();
    }
    return {
      backend: this.backendSelection.backend,
      diagnostics: this.getDiagnostics(),
    };
  }

  public getBackend(): 'canvas2d' | 'canvaskit' {
    return this.backendSelection.backend;
  }

  public getDiagnostics(): RendererSessionDiagnostics {
    return {
      backend: this.backendSelection.backend,
      mode: this.modeSelection.mode,
      profile: this.profile,
      selectionReason:
        this.backendSelection.backend === 'canvas2d' ? 'defaultCanvas2d' : 'canvasKit',
      documentDigest: this.documentDigest,
    };
  }
}
