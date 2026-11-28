import { CodeSymbolCard as SharedCodeSymbolCard, type CodeSymbolCardProps } from "../../../../../apps/narys/src/feature/architecture/ui/code-symbol-card";
import { ChangeMark, type ArchitectureChange } from "./architecture-visuals";

export type { CodeSymbol } from "../../../../../apps/narys/src/feature/architecture/ui/code-symbol-card";

export function CodeSymbolCard({ change, ...props }: Omit<CodeSymbolCardProps, "status" | "description" | "change"> & { change?: ArchitectureChange }) {
  return <SharedCodeSymbolCard {...props} description={change} status={change ? <ChangeMark change={change} /> : undefined} />;
}
