import TaskBoard from '@/components/TaskBoard';
import { listTasks } from '@/lib/tasks';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const initialTasks = await listTasks();
  return <TaskBoard initialTasks={initialTasks} />;
}
