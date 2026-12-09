import { QUIT_SMOKING_KB } from './knowledgeBase';

interface KbCache {
  content: string;
  timestamp: number;
}

let cachedKb: KbCache | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function ensureAndGetKnowledgeBase(env: any): Promise<{ content: string; source: string }> {
  const now = Date.now();
  if (cachedKb && (now - cachedKb.timestamp < CACHE_TTL_MS)) {
    return { content: cachedKb.content, source: 'memory-cache' };
  }

  const projectId = env.FIREBASE_PROJECT_ID || 'athletic-shade-bg33w';
  const databaseId = env.FIREBASE_DATABASE_ID || 'ai-studio-breathefreenicot-8a3a5178-1b84-4bee-aa9f-a7bcf67f4e4c';
  const apiKey = env.FIREBASE_API_KEY || '';

  const docUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/knowledge_bases/quit_smoking_kb${apiKey ? `?key=${apiKey}` : ''}`;

  try {
    // 1. Try reading from Firestore REST API
    const res = await fetch(docUrl, { method: 'GET' });
    
    if (res.ok) {
      const data = await res.json() as any;
      const storedContent = data?.fields?.content?.stringValue;
      if (storedContent) {
        cachedKb = { content: storedContent, timestamp: now };
        return { content: storedContent, source: 'firestore' };
      }
    }

    // 2. If not found (404) or empty, automatically seed it
    if (res.status === 404 || !res.ok) {
      const seedBody = {
        fields: {
          title: { stringValue: 'Quit-Smoking Method — Complete Chatbot Knowledge Base' },
          sourceFile: { stringValue: 'Quit Smoking Chatbot Knowledge Base_2.md' },
          version: { stringValue: '2.0' },
          updatedAt: { stringValue: new Date().toISOString() },
          content: { stringValue: QUIT_SMOKING_KB }
        }
      };

      const patchUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/knowledge_bases/quit_smoking_kb${apiKey ? `?key=${apiKey}` : ''}`;
      const patchRes = await fetch(patchUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seedBody)
      });

      if (patchRes.ok) {
        cachedKb = { content: QUIT_SMOKING_KB, timestamp: now };
        return { content: QUIT_SMOKING_KB, source: 'firestore-seeded' };
      }
    }
  } catch (err) {
    console.warn('Firestore KB sync error, using bundled fallback:', err);
  }

  // Fallback to bundled constant
  return { content: QUIT_SMOKING_KB, source: 'bundled-fallback' };
}
