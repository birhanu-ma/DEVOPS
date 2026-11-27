'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { TaskItem, TaskPriority } from '@/lib/types';

type FilterMode = 'all' | 'active' | 'completed';

interface HealthInfo {
  status: string;
  storageDriver: string;
  maxUploadMb: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function TaskBoard({ initialTasks }: { initialTasks: TaskItem[] }) {
  const [tasks, setTasks] = useState<TaskItem[]>(initialTasks);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(imageFile);
    setImagePreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [imageFile]);

  const stats = useMemo(() => {
    let completed = 0;
    let totalBytes = 0;
    for (const task of tasks) {
      if (task.completed) completed += 1;
      if (task.image) totalBytes += task.image.size;
      if (task.file) totalBytes += task.file.size;
    }
    return {
      total: tasks.length,
      completed,
      active: tasks.length - completed,
      totalBytes,
    };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'active') return tasks.filter((t) => !t.completed);
    if (filter === 'completed') return tasks.filter((t) => t.completed);
    return tasks;
  }, [tasks, filter]);

  function clearImage() {
    setImageFile(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }

  function clearDoc() {
    setDocFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a task title.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('priority', priority);
      if (imageFile) formData.append('image', imageFile);
      if (docFile) formData.append('file', docFile);

      const res = await fetch('/api/tasks', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Failed to create task.');
        return;
      }

      setTasks((prev) => [data.task, ...prev]);
      setTitle('');
      setDescription('');
      setPriority('medium');
      clearImage();
      clearDoc();
    } catch {
      setError('Network error while creating task.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(task: TaskItem) {
    setBusyId(task.id);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed: !task.completed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update task.');
        return;
      }
      setTasks((prev) => prev.map((t) => (t.id === task.id ? data.task : t)));
    } catch {
      setError('Network error while updating task.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(taskId: string) {
    setBusyId(taskId);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Failed to delete task.');
        return;
      }
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch {
      setError('Network error while deleting task.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1 className="title">DevOps Task Vault</h1>
          <p className="subtitle">
            Todo tracker with image &amp; file uploads — local disk today, bucket-ready architecture.
          </p>
        </div>

        <div className="status-pills">
          <span className="pill">
            <span className="dot" />
            {health ? `Storage: ${health.storageDriver}` : 'Checking health...'}
          </span>
          <span className="pill">
            Uploaded: {formatBytes(stats.totalBytes)}
          </span>
          <a href="/api/health" target="_blank" rel="noreferrer" className="pill">
            /api/health
          </a>
        </div>
      </header>

      <section className="card">
        <form className="form-grid" onSubmit={handleCreate}>
          <div className="row-2">
            <div>
              <label className="label" htmlFor="task-title">
                Task Title
              </label>
              <input
                id="task-title"
                className="input"
                type="text"
                placeholder="e.g. Configure Nginx reverse proxy and S3 bucket"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="label" htmlFor="task-priority">
                Priority
              </label>
              <select
                id="task-priority"
                className="select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="task-desc">
              Notes / Details
            </label>
            <textarea
              id="task-desc"
              className="textarea"
              placeholder="Optional deployment notes, commands, or server checklist..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="upload-grid">
            <div className="upload-box">
              <div className="upload-box-header">
                <span className="label" style={{ marginBottom: 0 }}>
                  Image Upload
                </span>
                {imageFile && (
                  <button type="button" className="btn btn-ghost" onClick={clearImage}>
                    Clear
                  </button>
                )}
              </div>
              <input
                ref={imageInputRef}
                className="file-input"
                type="file"
                accept="image/*"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
              />
              {imagePreviewUrl && (
                <img className="preview-thumb" src={imagePreviewUrl} alt="Selected preview" />
              )}
              {imageFile && (
                <span className="meta-text">
                  {imageFile.name} ({formatBytes(imageFile.size)})
                </span>
              )}
            </div>

            <div className="upload-box">
              <div className="upload-box-header">
                <span className="label" style={{ marginBottom: 0 }}>
                  File Upload
                </span>
                {docFile && (
                  <button type="button" className="btn btn-ghost" onClick={clearDoc}>
                    Clear
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                className="file-input"
                type="file"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
              />
              <span className="meta-text">
                {docFile
                  ? `${docFile.name} (${formatBytes(docFile.size)})`
                  : `Any file up to ${health?.maxUploadMb ?? 25} MB (PDF, ZIP, logs, configs)`}
              </span>
            </div>
          </div>

          {error && <div className="error-banner">{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Uploading & Saving...' : 'Add Task'}
            </button>
          </div>
        </form>
      </section>

      <div className="toolbar">
        <div className="tabs">
          <button
            type="button"
            className={`tab ${filter === 'all' ? 'tab-active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({stats.total})
          </button>
          <button
            type="button"
            className={`tab ${filter === 'active' ? 'tab-active' : ''}`}
            onClick={() => setFilter('active')}
          >
            Active ({stats.active})
          </button>
          <button
            type="button"
            className={`tab ${filter === 'completed' ? 'tab-active' : ''}`}
            onClick={() => setFilter('completed')}
          >
            Completed ({stats.completed})
          </button>
        </div>
      </div>

      <section className="task-list">
        {visibleTasks.length === 0 ? (
          <div className="card empty-state">
            No tasks in this view yet. Add a task with an image or file above to test uploads.
          </div>
        ) : (
          visibleTasks.map((task) => {
            const isBusy = busyId === task.id;
            return (
              <article key={task.id} className="card task-card">
                <div className="task-top">
                  <div className="task-left">
                    <input
                      className="checkbox"
                      type="checkbox"
                      checked={task.completed}
                      disabled={isBusy}
                      onChange={() => handleToggle(task)}
                      aria-label={`Mark ${task.title} completed`}
                    />
                    <div style={{ minWidth: 0 }}>
                      <h2 className={`task-title ${task.completed ? 'task-title-done' : ''}`}>
                        {task.title}
                      </h2>
                      {task.description && <p className="task-desc">{task.description}</p>}
                      <p className="meta-text" style={{ marginTop: '0.35rem' }}>
                        Created {new Date(task.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="task-actions">
                    <span className={`badge badge-${task.priority}`}>{task.priority}</span>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={isBusy}
                      onClick={() => handleDelete(task.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {(task.image || task.file) && (
                  <div className="attachments">
                    {task.image && (
                      <div className="attachment-box">
                        <a href={task.image.url} target="_blank" rel="noreferrer">
                          <img
                            className="attachment-img"
                            src={task.image.url}
                            alt={task.image.originalName}
                          />
                        </a>
                        <div className="attachment-footer">
                          <span className="meta-text">
                            Image: {task.image.originalName} ({formatBytes(task.image.size)})
                          </span>
                          <a
                            className="link-btn"
                            href={`${task.image.url}?download=1`}
                          >
                            Download
                          </a>
                        </div>
                      </div>
                    )}

                    {task.file && (
                      <div className="attachment-box" style={{ justifyContent: 'space-between' }}>
                        <div>
                          <div className="label" style={{ marginBottom: '0.25rem' }}>
                            Attached File
                          </div>
                          <div style={{ fontSize: '0.9rem', fontWeight: 600, wordBreak: 'break-word' }}>
                            {task.file.originalName}
                          </div>
                          <div className="meta-text" style={{ marginTop: '0.25rem' }}>
                            {task.file.mimeType} &middot; {formatBytes(task.file.size)}
                          </div>
                        </div>
                        <div className="attachment-footer">
                          <a className="link-btn" href={task.file.url} target="_blank" rel="noreferrer">
                            Open
                          </a>
                          <a className="link-btn" href={`${task.file.url}?download=1`}>
                            Download
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </main>
  );
}
