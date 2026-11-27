import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { deleteStoredFile } from './storage';
import type { Attachment, TaskItem, TaskPriority } from './types';

export function getDataDir(): string {
  const configured = process.env.DATA_DIR || './data';
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

function getTasksFilePath(): string {
  return path.join(getDataDir(), 'tasks.json');
}

// Serialize mutations to avoid concurrent write races on tasks.json.
let writeQueue: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => undefined);
  return next;
}

async function readTasksRaw(): Promise<TaskItem[]> {
  const filePath = getTasksFilePath();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function writeTasksRaw(tasks: TaskItem[]): Promise<void> {
  const dataDir = getDataDir();
  await fs.mkdir(dataDir, { recursive: true });
  const filePath = getTasksFilePath();
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(tasks, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function listTasks(): Promise<TaskItem[]> {
  const tasks = await readTasksRaw();
  return tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createTask(input: {
  title: string;
  description?: string;
  priority?: TaskPriority;
  image?: Attachment | null;
  file?: Attachment | null;
}): Promise<TaskItem> {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Task title is required.');
  }

  const now = new Date().toISOString();
  const task: TaskItem = {
    id: crypto.randomUUID(),
    title,
    description: (input.description || '').trim(),
    priority: input.priority || 'medium',
    completed: false,
    image: input.image || null,
    file: input.file || null,
    createdAt: now,
    updatedAt: now,
  };

  return withLock(async () => {
    const tasks = await readTasksRaw();
    tasks.unshift(task);
    await writeTasksRaw(tasks);
    return task;
  });
}

export async function updateTask(
  id: string,
  patch: { completed?: boolean; title?: string; description?: string; priority?: TaskPriority }
): Promise<TaskItem | null> {
  return withLock(async () => {
    const tasks = await readTasksRaw();
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return null;
    }

    const existing = tasks[index];
    const updated: TaskItem = {
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
      description: patch.description !== undefined ? patch.description.trim() : existing.description,
      priority: patch.priority !== undefined ? patch.priority : existing.priority,
      completed: patch.completed !== undefined ? patch.completed : existing.completed,
      updatedAt: new Date().toISOString(),
    };

    tasks[index] = updated;
    await writeTasksRaw(tasks);
    return updated;
  });
}

export async function deleteTask(id: string): Promise<boolean> {
  const removed = await withLock(async () => {
    const tasks = await readTasksRaw();
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return null;
    }
    const [target] = tasks.splice(index, 1);
    await writeTasksRaw(tasks);
    return target;
  });

  if (!removed) {
    return false;
  }

  // Remove associated stored objects after task metadata is removed.
  await Promise.all([
    removed.image ? deleteStoredFile(removed.image.key) : Promise.resolve(),
    removed.file ? deleteStoredFile(removed.file.key) : Promise.resolve(),
  ]);
  return true;
}
