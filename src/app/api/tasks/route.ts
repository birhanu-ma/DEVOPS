import { NextRequest, NextResponse } from 'next/server';
import { deleteStoredFile, saveUploadedFile } from '@/lib/storage';
import { createTask, listTasks } from '@/lib/tasks';
import type { Attachment, TaskPriority } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);

function parsePriority(raw: unknown): TaskPriority {
  if (typeof raw === 'string' && VALID_PRIORITIES.has(raw as TaskPriority)) {
    return raw as TaskPriority;
  }
  return 'medium';
}

export async function GET() {
  try {
    const tasks = await listTasks();
    return NextResponse.json({ tasks });
  } catch (err) {
    console.error('GET /api/tasks error:', err);
    return NextResponse.json({ error: 'Failed to load tasks.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let savedImage: Attachment | null = null;
  let savedFile: Attachment | null = null;

  try {
    const contentType = request.headers.get('content-type') || '';
    let title = '';
    let description = '';
    let priority: TaskPriority = 'medium';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      title = String(formData.get('title') || '');
      description = String(formData.get('description') || '');
      priority = parsePriority(formData.get('priority'));

      const imageEntry = formData.get('image');
      if (imageEntry instanceof File && imageEntry.size > 0) {
        savedImage = await saveUploadedFile(imageEntry, 'image');
      }

      const fileEntry = formData.get('file');
      if (fileEntry instanceof File && fileEntry.size > 0) {
        savedFile = await saveUploadedFile(fileEntry, 'file');
      }
    } else {
      const body = await request.json();
      title = String(body?.title || '');
      description = String(body?.description || '');
      priority = parsePriority(body?.priority);
    }

    if (!title.trim()) {
      await Promise.all([
        savedImage ? deleteStoredFile(savedImage.key) : Promise.resolve(),
        savedFile ? deleteStoredFile(savedFile.key) : Promise.resolve(),
      ]);
      return NextResponse.json({ error: 'Task title is required.' }, { status: 400 });
    }

    const task = await createTask({
      title,
      description,
      priority,
      image: savedImage,
      file: savedFile,
    });

    return NextResponse.json({ task }, { status: 201 });
  } catch (err) {
    await Promise.all([
      savedImage ? deleteStoredFile(savedImage.key) : Promise.resolve(),
      savedFile ? deleteStoredFile(savedFile.key) : Promise.resolve(),
    ]);
    const message = err instanceof Error ? err.message : 'Failed to create task.';
    const status = message.includes('exceeds') || message.includes('must be') || message.includes('empty') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
