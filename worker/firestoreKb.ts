import { QUIT_SMOKING_KB } from './knowledgeBase';

interface KbCache {
  content: string;
  timestamp: number;
}

let cachedKb: KbCache | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let quotaExhausted = false;

export async function ensureAndGetKnowledgeBase(env: any): Promise<{ content: string; source: string }> {
  const now = Date.now();
  if (cachedKb && (now - cachedKb.timestamp < CACHE_TTL_MS)) {
    return { content: cachedKb.content, source: 'memory-cache' };
  }

  // If quota was previously exhausted, skip remote Firestore calls to prevent spamming quota limits
  if (quotaExhausted) {
    return { content: QUIT_SMOKING_KB, source: 'bundled-fallback-quota-exhausted' };
  }

  const projectId = env.FIREBASE_PROJECT_ID || 'athletic-shade-bg33w';
  const databaseId = env.FIREBASE_DATABASE_ID || 'ai-studio-breathefreenicot-8a3a5178-1b84-4bee-aa9f-a7bcf67f4e4c';
  const apiKey = env.FIREBASE_API_KEY || '';

  const docUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/knowledge_bases/quit_smoking_kb${apiKey ? `?key=${apiKey}` : ''}`;

  try {
    // 1. Try reading from Firestore REST API
    const res = await fetch(docUrl, { method: 'GET' });
    
    if (res.status === 429) {
      quotaExhausted = true;
      console.warn('Firestore quota exceeded (429). Falling back to bundled knowledge base.');
      return { content: QUIT_SMOKING_KB, source: 'bundled-fallback-quota-exhausted' };
    }

    if (res.ok) {
      const data = await res.json() as any;
      const storedContent = data?.fields?.content?.stringValue;
      if (storedContent) {
        cachedKb = { content: storedContent, timestamp: now };
        return { content: storedContent, source: 'firestore' };
      }
    }

    // 2. If not found (404) or empty, automatically seed it (only if not quota exhausted)
    if ((res.status === 404 || !res.ok) && !quotaExhausted) {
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

      if (patchRes.status === 429) {
        quotaExhausted = true;
        console.warn('Firestore write quota exceeded (429) during seeding. Falling back to bundled knowledge base.');
        return { content: QUIT_SMOKING_KB, source: 'bundled-fallback-quota-exhausted' };
      }

      if (patchRes.ok) {
        cachedKb = { content: QUIT_SMOKING_KB, timestamp: now };
        return { content: QUIT_SMOKING_KB, source: 'firestore-seeded' };
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('429') || err?.message?.includes('RESOURCE_EXHAUSTED')) {
      quotaExhausted = true;
    }
    console.warn('Firestore KB sync error, using bundled fallback:', err?.message || err);
  }

  // Fallback to bundled constant
  return { content: QUIT_SMOKING_KB, source: 'bundled-fallback' };
}
