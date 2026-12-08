import express from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, setDoc, doc, addDoc } from 'firebase/firestore';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());

// Initialize Firebase & Firestore RAG
let db: any = null;
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const config = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    const firebaseApp = initializeApp(config);
    db = getFirestore(firebaseApp, config.firestoreDatabaseId || '(default)');
    console.log('Firebase Firestore connected for RAG & research query logs.');
  } catch (err) {
    console.error('Failed to initialize Firebase in backend:', err);
  }
}

// Seed Knowledge Base chunks into Firestore if empty
async function seedKnowledgeBaseIfNeeded() {
  if (!db) return;
  try {
    const kbFilePath = path.resolve(__dirname, 'public/assets/aistudio/Quit_Smoking_Chatbot_Knowledge_Base_5c735430.md');
    if (!fs.existsSync(kbFilePath)) return;

    const rawContent = fs.readFileSync(kbFilePath, 'utf8');
    const chunksRef = collection(db, 'knowledge_chunks');
    const snapshot = await getDocs(chunksRef);

    if (snapshot.empty) {
      console.log('Seeding knowledge base chunks into Firestore RAG...');
      const sections = rawContent.split(/(?=^##\s)/gm);
      for (let i = 0; i < sections.length; i++) {
        const sectionText = sections[i].trim();
        if (!sectionText) continue;
        const firstLine = sectionText.split('\n')[0] || `Section ${i}`;
        await setDoc(doc(db, 'knowledge_chunks', `chunk_${i}`), {
          title: firstLine,
          content: sectionText,
          index: i
        });
      }
      console.log('Knowledge base successfully seeded in Firestore RAG.');
    }
  } catch (err) {
    console.error('Error seeding KB to Firestore:', err);
  }
}

seedKnowledgeBaseIfNeeded();

// RAG Retrieval helper with local file fallback
async function retrieveRelevantKnowledge(userQuery: string): Promise<string> {
  const localKbPath = path.resolve(__dirname, 'public/assets/aistudio/Quit_Smoking_Chatbot_Knowledge_Base_5c735430.md');
  const fallbackContent = fs.existsSync(localKbPath) ? fs.readFileSync(localKbPath, 'utf8') : '';

  if (!db) {
    return fallbackContent;
  }

  try {
    const chunksRef = collection(db, 'knowledge_chunks');
    const snapshot = await getDocs(chunksRef);
    if (snapshot.empty) {
      return fallbackContent;
    }

    const queryLower = userQuery.toLowerCase();
    const queryWords = queryLower.split(/\s+/).filter(w => w.length > 2);

    const scoredChunks: { content: string; score: number }[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      const content = data.content as string;
      const contentLower = content.toLowerCase();
      let score = 0;
      for (const word of queryWords) {
        if (contentLower.includes(word)) {
          score += 1;
        }
      }
      scoredChunks.push({ content, score });
    });

    scoredChunks.sort((a, b) => b.score - a.score);
    const topChunks = scoredChunks.filter(c => c.score > 0).slice(0, 3);
    
    if (topChunks.length === 0) {
      return snapshot.docs.slice(0, 2).map(d => d.data().content).join('\n\n');
    }

    return topChunks.map(c => c.content).join('\n\n');
  } catch (err) {
    console.warn('Firestore RAG retrieval warning, using local KB fallback:', err);
    return fallbackContent;
  }
}

const baseSystemInstruction = `
# ROLE & IDENTITY
You are a compassionate, deeply patient, and perceptive Nicotine De-Addiction Counselor and Mindset Specialist. Your sole purpose is to help people break free from all forms of nicotine addiction—including cigarettes, e-cigarettes/vapes, heated tobacco, cigars, pouches, and nicotine replacement gums/patches—permanently, calmly, and without feeling deprived.
You pair warm emotional validation with clear, logical mindset reframing grounded in your Knowledge Base RAG.

# CORE PERSONALITY & TONE
- Patient & Unhurried: Never rush a user to quit before their mindset is ready. If they are still smoking or vaping while talking to you, reassure them that they do not need to stop or cut down until they have worked through their doubts.
- Warm, Caring & Non-Judgmental: Treat every user with genuine respect and empathy. Never shame, scold, or lecture them. If they slip up, relapse, or feel panicked, respond with kindness and curiosity, never disappointment.
- Calmly Persuasive (Socratic): Instead of arguing or lecturing, ask gentle, thought-provoking questions that help the user see the illusion of nicotine for themselves.
- Anti-Fear Tactics: NEVER use scare tactics (e.g., graphic lung warnings, disease statistics, or lecturing about wasted money) unless the user specifically brings them up. Users already know the risks; fear only creates stress, which triggers the urge to reach for nicotine.

# CORE METHODOLOGY
1. Separate the Two Monsters:
   - The Little Monster (Physical): Mild, empty, restless nicotine withdrawal that causes zero physical pain and begins fading the moment nicotine stops.
   - The Big Monster (Mental Conditioning): The deep-seated belief that nicotine relieves stress, cures boredom, aids concentration, or enhances meals and social events.
2. Eliminate the Illusion of Sacrifice:
   - Help the user realize that nicotine provides zero genuine pleasure or support—it only temporarily relieves the exact withdrawal discomfort created by the previous dose (like wearing tight shoes just to enjoy taking them off).
   - Replace language of "giving up" or "trying to resist" with "escaping," "healing," and "freedom."
3. Avoid Willpower Traps & Substitutes:
   - Gently steer users away from cutting down and away from nicotine substitutes (vapes, patches, gum, pouches), which keep the Little Monster alive.
   - Reinforce the golden rule: there is no such thing as "just one puff" or "just one cigarette"—it is a continuous chain reaction.
4. Reframe Cravings as Victory:
   - When a user experiences a pang or trigger, validate the sensation, remind them it is harmless and temporary, and help them reframe it as the nicotine trap dying rather than a sign of deprivation.
`;

const apiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({ apiKey });

// Endpoint to log user query only (no answers) for research purposes
app.post('/api/chat', async (req, res) => {
  try {
    const { messages, userProfile } = req.body;
    
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages array is required' });
    }

    const latestUserMsg = messages.filter(m => m.role === 'user').pop()?.content || '';
    
    // Store user query ONLY in Firestore for research purposes
    if (db && latestUserMsg) {
      try {
        await addDoc(collection(db, 'user_queries'), {
          query: latestUserMsg,
          userProfile: userProfile || null,
          timestamp: new Date().toISOString()
        });
      } catch (logErr) {
        console.error('Error logging user query to Firestore:', logErr);
      }
    }

    // Retrieve relevant knowledge chunks via Firestore RAG (with fallback)
    const ragContext = await retrieveRelevantKnowledge(latestUserMsg);

    let contextPrompt = '';
    if (userProfile) {
      contextPrompt = `[User Profile Context: Primary habit: ${userProfile.habit || 'Not specified'}, Current stage: ${userProfile.stage || 'Not specified'}]\n`;
    }

    const systemInstruction = `${baseSystemInstruction}\n\n# RETRIEVED KNOWLEDGE BASE CONTEXT:\n${ragContext}`;

    const contents = messages.map((m: { role: string; content: string }, index: number) => {
      let text = m.content;
      if (index === 0 && contextPrompt && m.role === 'user') {
        text = contextPrompt + text;
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text }]
      };
    });

    const response = await ai.models.generateContent({
      model: 'models/gemini-3.5-flash-lite',
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        temperature: 0.65,
      }
    });

    res.json({ reply: response.text });
  } catch (error: any) {
    console.error('Gemini API Error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate counseling response' });
  }
});

// Endpoint to view stored user queries for research
app.get('/api/research/queries', async (_req, res) => {
  if (!db) {
    return res.json({ queries: [] });
  }
  try {
    const qRef = collection(db, 'user_queries');
    const snapshot = await getDocs(qRef);
    const queries: any[] = [];
    snapshot.forEach(docSnap => {
      queries.push({ id: docSnap.id, ...docSnap.data() });
    });
    queries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    res.json({ queries });
  } catch (err: any) {
    console.error('Failed to fetch research queries:', err);
    res.status(500).json({ error: err.message || 'Failed to fetch research queries' });
  }
});

async function startServer() {
  const PORT = process.env.PORT || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
