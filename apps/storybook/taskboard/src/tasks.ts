export type TaskOperation = { readonly taskId: string; readonly type: 'COMPLETE' | 'REOPEN' };
export type TaskCommand = {
  readonly projectId: string;
  readonly operations: readonly TaskOperation[];
  readonly dryRun: boolean;
};
export type TaskResult = {
  readonly processed: number;
  readonly skipped: number;
  readonly dryRun: boolean;
};

export class Task {
  constructor(
    readonly id: string,
    readonly projectId: string,
    readonly title: string,
    private completed: boolean,
  ) {}

  canApply(type: TaskOperation['type']) {
    return type === 'COMPLETE' ? !this.completed : this.completed;
  }

  complete() {
    this.completed = true;
  }

  reopen() {
    this.completed = false;
  }

  fields() {
    return { id: this.id, projectId: this.projectId, title: this.title, completed: this.completed };
  }
}

export interface TaskRepository {
  findByProjectId(projectId: string): Promise<Task[]>;
  create(projectId: string, title: string): Promise<Task>;
  saveAll(tasks: readonly Task[]): Promise<void>;
}

export class TaskQueries {
  constructor(private readonly repository: TaskRepository) {}

  async list(projectId: string) {
    const tasks = await this.repository.findByProjectId(projectId);
    return tasks.map((task) => task.fields());
  }

  async create(projectId: string, title: string) {
    const task = await this.repository.create(projectId, title);
    return task.fields();
  }
}

export class ApplyTaskOperationsService {
  constructor(private readonly repository: TaskRepository) {}

  async execute(command: TaskCommand): Promise<TaskResult> {
    const tasks = await this.repository.findByProjectId(command.projectId);
    const changedTasks = new Map<string, Task>();
    let processed = 0;
    let skipped = 0;

    for (const operation of command.operations) {
      const task: Task | undefined = tasks.find((candidate) => candidate.id === operation.taskId);
      if (!task || !task.canApply(operation.type)) {
        skipped++;
        continue;
      }

      switch (operation.type) {
        case 'COMPLETE':
          task.complete();
          break;
        case 'REOPEN':
          task.reopen();
          break;
      }

      changedTasks.set(task.id, task);
      processed++;
    }

    if (processed > 0 && !command.dryRun) {
      await this.repository.saveAll([...changedTasks.values()]);
    }

    return { processed, skipped, dryRun: command.dryRun };
  }
}
