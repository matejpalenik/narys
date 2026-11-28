/** Identifies an evidence claim to inspect inside the visible map scope. */
export interface CanvasInspection {
  readonly id: string;
  readonly claimId: string;
  readonly scopeId: string;
  readonly label: string;
}

/** Opens an inspection and stores its keyboard focus origin. */
export type InspectClaim = (selection: CanvasInspection, opener: HTMLElement) => void;
