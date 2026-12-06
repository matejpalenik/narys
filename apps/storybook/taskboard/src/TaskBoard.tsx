'use client';

import { useEffect, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import type { TaskOperation, TaskResult } from './tasks';

type TaskItem = { readonly id: string; readonly title: string; readonly completed: boolean };

async function listTasks(projectId: string): Promise<TaskItem[]> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
    method: 'GET',
  });
  if (!response.ok) throw new Error('Could not load tasks');
  return response.json();
}

async function createTask(projectId: string, title: string) {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) throw new Error('Could not create task');
}

async function submitOperations(
  projectId: string,
  operations: readonly TaskOperation[],
): Promise<TaskResult> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operations, dryRun: false }),
  });
  if (!response.ok) throw new Error('Could not update tasks');
  return response.json();
}

export function TaskBoard({ projectId }: { readonly projectId: string }) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [result, setResult] = useState('');
  useEffect(() => {
    let current = true;
    void listTasks(projectId).then(
      (items) => {
        if (current) setTasks(items);
      },
      () => {
        if (current) setResult('Could not load tasks');
      },
    );
    return () => {
      current = false;
    };
  }, [projectId]);
  return (
    <main>
      <h1>Project tasks</h1>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const title = String(new FormData(form).get('title') ?? '').trim();
          if (!title) return;
          try {
            await createTask(projectId, title);
            setTasks(await listTasks(projectId));
            form.reset();
          } catch {
            setResult('Could not create task');
          }
        }}
      >
        <label>
          Task title <input name="title" required />
        </label>
        <Button type="submit">Create task</Button>
      </form>
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            {task.title}
            <Button
              type="button"
              onClick={async () => {
                try {
                  const summary = await submitOperations(projectId, [
                    { taskId: task.id, type: task.completed ? 'REOPEN' : 'COMPLETE' },
                  ]);
                  setResult(`${summary.processed} updated, ${summary.skipped} skipped`);
                  setTasks(await listTasks(projectId));
                } catch {
                  setResult('Could not update tasks');
                }
              }}
            >
              {task.completed ? 'Reopen' : 'Complete'}
            </Button>
          </li>
        ))}
      </ul>
      <p role="status">{result}</p>
    </main>
  );
}
