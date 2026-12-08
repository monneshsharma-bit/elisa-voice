export type ThemePreference = 'light' | 'dark' | 'system';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  content: string;
  isImage: boolean;
}

export interface TokenUsage {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface WebSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  model?: string;
  attachments?: Attachment[];
  feedback?: 'up' | 'down' | null;
  error?: string;
  usage?: TokenUsage;
  durationMs?: number;
  webSearchUsed?: boolean;
  sources?: WebSource[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  archived: boolean;
  model: string;
  messages: ChatMessage[];
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  available: boolean;
}

export interface ProviderOption {
  id: string;
  name: string;
  configured: boolean;
  phaseNotice?: string;
  models: ModelOption[];
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  customInstruction: string;
}
