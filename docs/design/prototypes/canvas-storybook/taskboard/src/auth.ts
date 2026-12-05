import type { DatabaseSync } from 'node:sqlite';

export class ProjectAccess {
  constructor(private readonly db: DatabaseSync) {}

  resolveSession(request: Request) {
    const token = request.headers.get('cookie')?.match(/(?:^|;\s*)taskboard_session=([^;]+)/u)?.[1];
    if (!token) return undefined;
    const session = this.db
      .prepare('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?')
      .get(token, Date.now());
    return typeof session?.user_id === 'string' ? session.user_id : undefined;
  }

  mayEdit(userId: string, projectId: string) {
    const membership = this.db
      .prepare('SELECT can_edit FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, userId);
    return membership?.can_edit === 1;
  }
}
