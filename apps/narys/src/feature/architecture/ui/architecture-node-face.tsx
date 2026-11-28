import { Braces } from 'lucide-react';

/** Shows the identity of a source-level element on the selected map. */
export interface ArchitectureNodeFaceProps {
  readonly name: string;
}

/** Presents a compact source-level element using the Carbon code treatment. */
export function ArchitectureNodeFace({ name }: ArchitectureNodeFaceProps) {
  return (
    <span className="narys-node-face">
      <Braces aria-hidden="true" size={20} />
      <strong>{name}</strong>
    </span>
  );
}
