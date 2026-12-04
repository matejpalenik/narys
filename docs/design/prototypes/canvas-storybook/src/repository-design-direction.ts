import { createContext } from "react";

export type RepositoryDesignDirection =
  | "compact-neutral"
  | "matte-graphite"
  | "canvas-studio"
  | "dependency-review"
  | "evidence-dock";

export const RepositoryDesignContext = createContext<RepositoryDesignDirection | undefined>(undefined);
