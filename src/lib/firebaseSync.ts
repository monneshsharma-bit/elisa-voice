import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  query,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, syncFirebaseUserAccount } from './firebase';
import {
  AvatarSettings,
  ChatMessage,
  Conversation,
  MemoryCategory,
  MemoryItem,
  ThemePreference,
} from '../types/chat';
import { stripSensitiveFromMemory } from './memoryManager';

function toMillis(ts: unknown, fallback = Date.now()): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return fallback;
}

function safeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `id_${Date.now()}`;
}

export async function pushAndMergeCloudSync(params: {
  userName: string;
  memories: MemoryItem[];
  conversations: Conversation[];
  theme: ThemePreference;
  selectedModel: string;
  avatarSettings: AvatarSettings;
  memoryEnabled: boolean;
}): Promise<{
  mergedMemories: MemoryItem[];
  mergedConversations: Conversation[];
  cloudPrefs?: {
    theme: ThemePreference;
    selectedModel: string;
    memoryEnabled: boolean;
    avatarPatch: Partial<AvatarSettings>;
  };
  syncedAt: number;
}> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Gmail Sign-In is required for cloud sync.');
  }
  const uid = user.uid;

  // Ensure root user doc exists for Master Gate rules
  await syncFirebaseUserAccount({ displayName: params.userName });

  // 1. Merge Memories (newest updatedAt wins; API keys stripped)
  const memCol = collection(db, 'users', uid, 'memories');
  const remoteMemSnap = await getDocs(query(memCol, where('ownerId', '==', uid)));
  const memoryMap = new Map<string, MemoryItem>();

  for (const d of remoteMemSnap.docs) {
    const data = d.data();
    const item: MemoryItem = {
      id: d.id,
      category: (data.category as MemoryCategory) || 'fact',
      content: stripSensitiveFromMemory(String(data.content || '')),
      enabled: Boolean(data.enabled),
      createdAt: toMillis(data.createdAt),
      updatedAt: toMillis(data.updatedAt),
    };
    if (item.content) memoryMap.set(item.id, item);
  }

  for (const localMem of params.memories) {
    const id = safeDocId(localMem.id);
    const sanitized = stripSensitiveFromMemory(localMem.content).slice(0, 400);
    if (!sanitized) continue;
    const remote = memoryMap.get(id);
    if (!remote || localMem.updatedAt > remote.updatedAt) {
      const mRef = doc(db, 'users', uid, 'memories', id);
      if (!remote) {
        await setDoc(mRef, {
          ownerId: uid,
          category: localMem.category,
          content: sanitized,
          enabled: localMem.enabled,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(mRef, {
          category: localMem.category,
          content: sanitized,
          enabled: localMem.enabled,
          updatedAt: serverTimestamp(),
        });
      }
      memoryMap.set(id, { ...localMem, id, content: sanitized });
    }
  }

  // 2. Sync Workspace Preferences (non-secret; NEVER stores API keys or DPAPI secrets)
  const prefRef = doc(db, 'users', uid, 'preferences', 'workspace');
  const prefSnap = await getDoc(prefRef);
  let cloudPrefs:
    | {
        theme: ThemePreference;
        selectedModel: string;
        memoryEnabled: boolean;
        avatarPatch: Partial<AvatarSettings>;
      }
    | undefined;

  const prefPayload = {
    ownerId: uid,
    theme: params.theme,
    selectedModel: params.selectedModel.slice(0, 80),
    speechSpeed: Number(params.avatarSettings.speechSpeed || 1),
    skinTone: params.avatarSettings.skinTone || 'fair',
    greetingPhrase: (params.avatarSettings.greetingPhrase || 'Hi {name}, how can I help?').slice(0, 140),
    preferredVoiceURI: (params.avatarSettings.preferredVoiceURI || '').slice(0, 180),
    voiceLanguage: params.avatarSettings.voiceLanguage || 'auto',
    memoryEnabled: params.memoryEnabled,
  };

  if (!prefSnap.exists()) {
    await setDoc(prefRef, {
      ...prefPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const rData = prefSnap.data();
    cloudPrefs = {
      theme: (rData.theme as ThemePreference) || params.theme,
      selectedModel: String(rData.selectedModel || params.selectedModel),
      memoryEnabled: typeof rData.memoryEnabled === 'boolean' ? rData.memoryEnabled : params.memoryEnabled,
      avatarPatch: {
        speechSpeed: typeof rData.speechSpeed === 'number' ? rData.speechSpeed : undefined,
        skinTone: typeof rData.skinTone === 'string' ? (rData.skinTone as AvatarSettings['skinTone']) : undefined,
        greetingPhrase: typeof rData.greetingPhrase === 'string' ? rData.greetingPhrase : undefined,
        preferredVoiceURI: typeof rData.preferredVoiceURI === 'string' ? rData.preferredVoiceURI : undefined,
        voiceLanguage:
          rData.voiceLanguage === 'hi-IN' || rData.voiceLanguage === 'en-US' || rData.voiceLanguage === 'auto'
            ? rData.voiceLanguage
            : undefined,
      },
    };
    const prefUpdate = {
      theme: prefPayload.theme,
      selectedModel: prefPayload.selectedModel,
      speechSpeed: prefPayload.speechSpeed,
      skinTone: prefPayload.skinTone,
      greetingPhrase: prefPayload.greetingPhrase,
      preferredVoiceURI: prefPayload.preferredVoiceURI,
      voiceLanguage: prefPayload.voiceLanguage,
      memoryEnabled: prefPayload.memoryEnabled,
    };
    await updateDoc(prefRef, {
      ...prefUpdate,
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Merge Conversations (up to 25 recent non-archived/archived conversations & messages)
  const convCol = collection(db, 'users', uid, 'conversations');
  const remoteConvSnap = await getDocs(query(convCol, where('ownerId', '==', uid)));
  const convMap = new Map<string, Conversation>();

  for (const cDoc of remoteConvSnap.docs) {
    const d = cDoc.data();
    const msgCol = collection(db, 'users', uid, 'conversations', cDoc.id, 'messages');
    const msgSnap = await getDocs(query(msgCol, where('ownerId', '==', uid)));
    const msgs: ChatMessage[] = msgSnap.docs
      .map((md) => {
        const mdData = md.data();
        return {
          id: md.id,
          role: mdData.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: String(mdData.content || ''),
          model: mdData.model ? String(mdData.model) : undefined,
          createdAt: toMillis(mdData.createdAt),
        };
      })
      .sort((a, b) => a.createdAt - b.createdAt);

    convMap.set(cDoc.id, {
      id: cDoc.id,
      title: String(d.title || 'Synced Chat'),
      model: String(d.model || 'gemini-3.5-flash-lite'),
      pinned: Boolean(d.pinned),
      archived: Boolean(d.archived),
      createdAt: toMillis(d.createdAt),
      updatedAt: toMillis(d.updatedAt),
      messages: msgs,
    });
  }

  for (const localConv of params.conversations.slice(0, 25)) {
    const cid = safeDocId(localConv.id);
    const remoteConv = convMap.get(cid);
    const cleanTitle = (localConv.title || 'Conversation').trim().slice(0, 120) || 'Conversation';
    const safeModel = (localConv.model || 'gemini-3.5-flash-lite').slice(0, 64);

    if (!remoteConv || localConv.updatedAt > remoteConv.updatedAt) {
      const cRef = doc(db, 'users', uid, 'conversations', cid);
      if (!remoteConv) {
        await setDoc(cRef, {
          ownerId: uid,
          title: cleanTitle,
          model: safeModel,
          messageCount: Math.min(5000, localConv.messages.length),
          pinned: localConv.pinned,
          archived: localConv.archived,
          status: localConv.archived ? 'archived' : 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (!remoteConv.archived) {
        await updateDoc(cRef, {
          title: cleanTitle,
          model: safeModel,
          messageCount: Math.min(5000, localConv.messages.length),
          pinned: localConv.pinned,
          archived: localConv.archived,
          status: localConv.archived ? 'archived' : 'active',
          updatedAt: serverTimestamp(),
        });
      } else if (remoteConv.archived && !localConv.archived) {
        await updateDoc(cRef, {
          archived: false,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }

      const existingMsgIds = new Set((remoteConv?.messages ?? []).map((m) => safeDocId(m.id)));
      for (const m of localConv.messages.slice(-40)) {
        const mid = safeDocId(m.id);
        const text = (m.content || '').trim().slice(0, 32000);
        if (!text || existingMsgIds.has(mid)) continue;
        await setDoc(doc(db, 'users', uid, 'conversations', cid, 'messages', mid), {
          ownerId: uid,
          conversationId: cid,
          role: m.role,
          content: text,
          model: (m.model || safeModel).slice(0, 80),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      convMap.set(cid, { ...localConv, id: cid });
    }
  }

  return {
    mergedMemories: Array.from(memoryMap.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    mergedConversations: Array.from(convMap.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    cloudPrefs,
    syncedAt: Date.now(),
  };
}
