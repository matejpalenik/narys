import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/Primitives/Link";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@narys/ui/legacy/catalog/Card";
import { withPrimitivePreview } from "./primitive-preview";

const meta = {
  title: "Narys/Legacy Primitives/Card",
  component: Card,
  tags: ["narys-catalog", "!dev"],
  decorators: [withPrimitivePreview],
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Summary: Story = {
  render: () => <Card className="min-w-0 max-w-lg">
    <CardHeader>
      <CardTitle>Repository overview</CardTitle>
      <CardDescription>Source-backed architecture for the pinned revision.</CardDescription>
    </CardHeader>
    <CardContent>8 top-level components</CardContent>
    <CardFooter><Link variant="outline" href="https://github.com/matejpalenik/narys">Open repository</Link></CardFooter>
  </Card>,
};
