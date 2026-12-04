import type { Decorator } from "@storybook/react-vite";
import type { ReactNode } from "react";
import "../posthog-purge-review.css";
import "../expandable-workflow.css";
import "../repository-file-index.css";
import "../zipline-workflow-relationships.css";

export const withCanvasTheme: Decorator = Story => (
  <div className="narys posthog-review" data-direction="light" data-look="carbon" data-schematic>
    <Story />
  </div>
);

export function InspectorComponentPreview({ children }: { readonly children: ReactNode }) {
  return <div className="stage" style={{ width: "min(100%, 432px)", alignSelf: "center" }}>{children}</div>;
}
