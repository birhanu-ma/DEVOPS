import { NextRequest, NextResponse } from 'next/server';
import { deleteTask, updateTask } from '@/lib/tasks';
import type { TaskPriority } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    const patch: {
      completed?: boolean;
      title?: string;
      description?: string;
      priority?: TaskPriority;
    } = {};

    if (typeof body?.completed === 'boolean') {
      patch.completed = body.completed;
    }
    if (typeof body?.title === 'string') {
      patch.title = body.title;
    }
    if (typeof body?.description === 'string') {
      patch.description = body.description;
    }
    if (body?.priority === 'low' || body?.priority === 'medium' || body?.priority === 'high') {
      patch.priority = body.priority;
    }

    const task = await updateTask(id, patch);
    if (!task) {
      return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    }
    return NextResponse.json({ task });
  } catch (err) {
    console.error('PATCH /api/tasks/[id] error:', err);
    return NextResponse.json({ error: 'Failed to update task.' }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const deleted = await deleteTask(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error('DELETE /api/tasks/[id] error:', err);
    return NextResponse.json({ error: 'Failed to delete task.' }, { status: 500 });
  }
}
