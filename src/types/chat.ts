export type ThemePreference = 'light' | 'dark' | 'system';

export type WorkspaceLanguage = 'auto' | 'en' | 'hi' | 'hinglish';

export type ActiveSection = 'chat' | 'images' | 'library' | 'plugins' | 'scheduled' | 'maps' | 'jobs';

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

export type ToolActionId =
  | 'create-image'
  | 'edit-image'
  | 'create-video'
  | 'deep-research'
  | 'upload-files'
  | 'analyze-image'
  | 'generate-code'
  | 'create-documents'
  | 'generate-audio'
  | 'data-analysis';

export interface GeneratedMediaItem {
  id: string;
  kind: 'image' | 'video' | 'audio';
  title: string;
  mimeType: string;
  dataUrl: string;
  model?: string;
}

export interface GeneratedDocItem {
  id: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'txt' | 'html' | 'zip';
  filename: string;
  title: string;
  content: string;
}

export interface GeneratedProjectFile {
  path: string;
  language: string;
  content: string;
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
  media?: GeneratedMediaItem[];
  documents?: GeneratedDocItem[];
  projectFiles?: GeneratedProjectFile[];
  toolUsed?: ToolActionId;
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

export interface LibraryVisualAsset {
  id: string;
  title: string;
  prompt: string;
  style: string;
  aspectRatio: '1:1' | '16:9' | '4:3' | '3:4';
  svg?: string;
  imageDataUrl?: string;
  engineUsed?: string;
  createdAt: number;
}

export interface ScheduledTask {
  id: string;
  title: string;
  prompt: string;
  cadence: 'manual' | 'hourly' | 'daily';
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number;
  lastConversationId?: string;
  lastStatus?: 'ok' | 'error';
  lastError?: string;
}

export interface PluginSettings {
  webSearch: boolean;
  urlContext: boolean;
  voiceDictation: boolean;
  speechOutput: boolean;
}

export interface SidebarPrefs {
  showImages: boolean;
  showLibrary: boolean;
  showPlugins: boolean;
  showMore: boolean;
}

export type AvatarSkinTone = 'porcelain' | 'fair' | 'warm' | 'golden' | 'olive' | 'caramel';

export interface AvatarSettings {
  speechSpeed: number;
  greetingPhrase: string;
  skinTone: AvatarSkinTone;
  autoSingInFreeTime: boolean;
  preferredVoiceURI?: string;
  voiceLanguage?: 'auto' | 'hi-IN' | 'en-US';
}

export type MemoryCategory = 'preference' | 'personal' | 'work' | 'instruction' | 'fact';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PendingMemorySuggestion {
  id: string;
  category: MemoryCategory;
  content: string;
  sourcePreview: string;
}

export type VaultProviderKey =
  | 'GEMINI_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'OLLAMA_BASE_URL'
  | 'SD_WEBUI_URL';

export interface VaultStatusEntry {
  configured: boolean;
  preview: string;
  source: 'dpapi' | 'env' | 'none';
}

export interface VaultStatusResponse {
  available: boolean;
  encryptionBackend: string;
  entries: Record<VaultProviderKey, VaultStatusEntry>;
}

export interface PickedDesktopDocument {
  name: string;
  size: number;
  mimeType: string;
  ext: string;
  base64: string;
}

declare global {
  interface Window {
    elisaDesktop?: {
      platform: string;
      isDesktopApp: boolean;
      version: string;
      vault: {
        getStatus: () => Promise<VaultStatusResponse>;
        setKey: (
          provider: VaultProviderKey,
          value: string
        ) => Promise<{ ok: boolean; error?: string; status?: VaultStatusResponse }>;
        deleteKey: (
          provider: VaultProviderKey
        ) => Promise<{ ok: boolean; status?: VaultStatusResponse }>;
        testProvider: (
          provider: 'gemini' | 'openai' | 'anthropic' | 'ollama' | 'sd'
        ) => Promise<{ ok: boolean; message: string }>;
      };
      files: {
        pickDocuments: () => Promise<{ canceled: boolean; files: PickedDesktopDocument[] }>;
      };
      system: {
        openVaultFolder: () => Promise<{ ok: boolean }>;
        importEnvFile: () => Promise<{ ok: boolean; canceled?: boolean; importedKeys?: string[]; message?: string }>;
      };
    };
  }
}

export type JobApplicationStatus = 'Ready to Send' | 'Applied' | 'Manual Review';

export interface MasterJobProfile {
  fullName: string;
  targetRole: string;
  preferredRegions: string[];
  expectedSalary: string;
  visaSponsorship: string;
  engineeringTools: string;
  resumeFileName: string;
  resumeText: string;
  updatedAt: number;
}

export interface RecruiterQaItem {
  id: string;
  question: string;
  answer: string;
}

export interface TailoredQaAnswer {
  question: string;
  answer: string;
}

export interface JobApplicationRecord {
  id: string;
  company: string;
  roleTitle: string;
  location: string;
  jobDescription: string;
  matchScore: number;
  strengths: string[];
  gaps: string[];
  tailoredSummary: string;
  coverLetter: string;
  tailoredAnswers: TailoredQaAnswer[];
  status: JobApplicationStatus;
  createdAt: number;
  updatedAt: number;
}
