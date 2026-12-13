import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from '@narys/ui/components/badge';
import { Card, CardHeader, CardTitle, CardDescription } from '@narys/ui/components/card';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@narys/ui/components/empty';
import { Item, ItemContent, ItemTitle, ItemDescription } from '@narys/ui/components/item';
import { Progress, ProgressLabel } from '@narys/ui/components/progress';
import { Spinner } from '@narys/ui/components/spinner';
import {
  Table,
  TableHeader,
  TableRow,
  TableBody,
  TableHead,
  TableCell,
} from '@narys/ui/components/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@narys/ui/components/tabs';

const meta = {
  title: 'Narys/Primitives/Content',
  tags: ['narys-catalog'],
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-64 max-w-[calc(100vw-2rem)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const Status: Story = { name: 'Badge', render: () => <Badge>Active</Badge> };
export const Profile: Story = {
  name: 'Card',
  render: () => (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Manage your account details.</CardDescription>
      </CardHeader>
    </Card>
  ),
};
export const EmptyState: Story = {
  name: 'Empty',
  render: () => (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No projects</EmptyTitle>
        <EmptyDescription>Create a project to get started.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  ),
};
export const Session: Story = {
  name: 'Item',
  render: () => (
    <Item variant="outline">
      <ItemContent>
        <ItemTitle>Current session</ItemTitle>
        <ItemDescription>Chrome on macOS</ItemDescription>
      </ItemContent>
    </Item>
  ),
};
export const Upload: Story = {
  name: 'Progress',
  render: () => (
    <Progress value={60}>
      <ProgressLabel>Uploading</ProgressLabel>
    </Progress>
  ),
};
export const Loading: Story = { name: 'Spinner', render: () => <Spinner /> };
export const Members: Story = {
  name: 'Table',
  render: () => (
    <Table aria-label="Members">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Role</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Alex</TableCell>
          <TableCell>Viewer</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};
export const Settings: Story = {
  name: 'Tabs',
  render: () => (
    <Tabs defaultValue="account">
      <TabsList aria-label="Settings">
        <TabsTrigger value="account">Account</TabsTrigger>
        <TabsTrigger value="security">Security</TabsTrigger>
      </TabsList>
      <TabsContent value="account">Profile details</TabsContent>
      <TabsContent value="security">Active sessions</TabsContent>
    </Tabs>
  ),
};
