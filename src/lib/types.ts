export type TaskPriority = 'low' | 'medium' | 'high';

export type AttachmentKind = 'image' | 'file';

export interface Attachment {
  key: string;
  originalName: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  url: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  completed: boolean;
  image: Attachment | null;
  file: Attachment | null;
  createdAt: string;
  updatedAt: string;
}
