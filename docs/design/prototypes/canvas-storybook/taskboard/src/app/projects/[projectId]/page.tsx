import { TaskBoard } from '../../../TaskBoard';

export default async function ProjectPage({
  params,
}: {
  readonly params: Promise<{ readonly projectId: string }>;
}) {
  const { projectId } = await params;
  return <TaskBoard projectId={projectId} />;
}
