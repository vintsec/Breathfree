import { GoogleGenAI } from '@google/genai';
import { ensureAndGetKnowledgeBase } from './firestoreKb';

export interface Env {
  CF_ACCOUNT_ID: string;
  CF_GATEWAY_ID: string;
  CF_API_TOKEN?: string;
  GEMINI_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_DATABASE_ID?: string;
  FIREBASE_API_KEY?: string;
  AI?: any;
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

// In-memory fallback store for research queries (user queries only, no answers)
const memoryResearchQueries: { id: string; query: string; timestamp: string; userProfile?: any }[] = [];

export default {
  async fetch(request: Request, env: Env, ctx: any): Promise<Response> {
    const url = new URL(request.url);

    // API route: GET /api/research/queries
    if (url.pathname === '/api/research/queries' && request.method === 'GET') {
      return new Response(JSON.stringify({ queries: memoryResearchQueries }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // API route: POST /api/kb/sync
    if (url.pathname === '/api/kb/sync' && request.method === 'POST') {
      try {
        const result = await ensureAndGetKnowledgeBase(env);
        return new Response(JSON.stringify({ success: true, source: result.source, message: 'Knowledge base synced successfully' }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // API route: POST /api/chat
    if (url.pathname === '/api/chat' && request.method === 'POST') {
      try {
        const body = await request.json() as { messages?: { role: string; content: string }[]; userProfile?: any };
        const { messages, userProfile } = body;

        if (!messages || !Array.isArray(messages)) {
          return new Response(JSON.stringify({ error: 'Messages array is required' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          });
        }

        const latestUserMsg = messages.filter(m => m.role === 'user').pop()?.content || '';

        // Store user query ONLY (no answers) in memory/research log
        if (latestUserMsg) {
          memoryResearchQueries.unshift({
            id: 'q_' + Date.now(),
            query: latestUserMsg,
            timestamp: new Date().toISOString(),
            userProfile: userProfile || null
          });
        }

        // Retrieve full knowledge base via Firestore auto-seeding/RAG without truncation
        const kbResult = await ensureAndGetKnowledgeBase(env);

        const systemInstruction = `
# ROLE & IDENTITY
You are a compassionate, deeply patient, and perceptive Nicotine De-Addiction Counselor and Mindset Specialist. Your sole purpose is to help people break free from all forms of nicotine addiction—including cigarettes, e-cigarettes/vapes, heated tobacco, cigars, pouches, and nicotine replacement gums/patches—permanently, calmly, and without feeling deprived.
You pair warm emotional validation with clear, logical mindset reframing grounded strictly in your attached Knowledge Base.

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

---
# KNOWLEDGE BASE REFERENCE (Source: ${kbResult.source})
${kbResult.content}
`;

        let contextPrompt = '';
        if (userProfile) {
          contextPrompt = `[User Profile Context: Primary habit: ${userProfile.habit || 'Not specified'}, Current stage: ${userProfile.stage || 'Not specified'}]\n`;
        }

        const formattedMessages = messages.map((m, idx) => {
          let text = m.content;
          if (idx === 0 && contextPrompt && m.role === 'user') {
            text = contextPrompt + text;
          }
          return {
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: text
          };
        });

        const fullMessages = [
          { role: 'system', content: systemInstruction },
          ...formattedMessages
        ];

        // 1. Try Cloudflare AI Gateway OpenAI-compatible endpoint with telemetry and conditional authorization
        let aiGatewaySuccess = false;
        if (env.CF_ACCOUNT_ID && env.CF_GATEWAY_ID) {
          try {
            const gatewayUrl = `https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/${env.CF_GATEWAY_ID}/compat/chat/completions`;
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
            };
            if (env.CF_API_TOKEN && env.CF_API_TOKEN.trim() !== '') {
              headers['Authorization'] = `Bearer ${env.CF_API_TOKEN}`;
              headers['cf-aig-authorization'] = `Bearer ${env.CF_API_TOKEN}`;
            }

            const gatewayRes = await fetch(gatewayUrl, {
              method: 'POST',
              headers,
              body: JSON.stringify({
                model: 'custom/my-auto',
                messages: fullMessages,
                temperature: 0.65,
                max_tokens: 16384,
                reasoning_effort: 'low',
                stream: true,
              }),
            });

            if (gatewayRes.ok && gatewayRes.body) {
              aiGatewaySuccess = true;
              return new Response(gatewayRes.body, {
                headers: {
                  'Content-Type': 'text/event-stream',
                  'Cache-Control': 'no-cache',
                  'Connection': 'keep-alive',
                }
              });
            } else {
              console.warn(`AI Gateway returned HTTP status ${gatewayRes.status}`);
            }
          } catch (gwErr: any) {
            console.warn('AI Gateway routing failed, falling back...', gwErr?.message || gwErr);
          }
        }

        // 2. Fallback to Google AI Studio (@google/genai) if GEMINI_API_KEY is present
        const geminiKey = env.GEMINI_API_KEY || (typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : '');
        let geminiSuccess = false;
        if (geminiKey) {
          try {
            const aiSdk = new GoogleGenAI({ apiKey: geminiKey });
            const geminiContents = messages.map((m, idx) => {
              let text = m.content;
              if (idx === 0 && contextPrompt && m.role === 'user') {
                text = contextPrompt + text;
              }
              return {
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text }]
              };
            });

            const geminiRes = await aiSdk.models.generateContent({
              model: 'models/gemini-3.5-flash-lite',
              contents: geminiContents,
              config: {
                systemInstruction: systemInstruction,
                temperature: 0.65,
                maxOutputTokens: 16384,
              }
            });

            const replyText = geminiRes.text || '';
            if (replyText) {
              geminiSuccess = true;
              const encoder = new TextEncoder();
              const sseStream = new ReadableStream({
                start(controller) {
                  const payload = JSON.stringify({ choices: [{ delta: { content: replyText } }] });
                  controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                }
              });

              return new Response(sseStream, {
                headers: {
                  'Content-Type': 'text/event-stream',
                  'Cache-Control': 'no-cache',
                  'Connection': 'keep-alive',
                }
              });
            }
          } catch (geminiErr: any) {
            console.warn('Gemini direct fallback failed...', geminiErr?.message || geminiErr);
          }
        }

        // 3. Fallback to Workers AI binding if available
        if (!aiGatewaySuccess && !geminiSuccess && env.AI) {
          try {
            const aiStream = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
              messages: fullMessages,
              temperature: 0.65,
              max_tokens: 16384,
              stream: true,
            });

            const encoder = new TextEncoder();
            const transformStream = new TransformStream({
              transform(chunk, controller) {
                const text = typeof chunk === 'string' ? chunk : (chunk.response || JSON.stringify(chunk));
                const ssePayload = JSON.stringify({
                  choices: [{ delta: { content: text } }]
                });
                controller.enqueue(encoder.encode(`data: ${ssePayload}\n\n`));
              },
              flush(controller) {
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              }
            });

            if (aiStream instanceof ReadableStream) {
              const piped = aiStream.pipeThrough(new TextDecoderStream()).pipeThrough(transformStream);
              return new Response(piped, {
                headers: {
                  'Content-Type': 'text/event-stream',
                  'Cache-Control': 'no-cache',
                  'Connection': 'keep-alive',
                }
              });
            }
          } catch (aiErr: any) {
            console.warn('Workers AI fallback failed...', aiErr?.message || aiErr);
          }
        }

        return new Response(JSON.stringify({ error: 'No available AI provider or gateway configured' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });

      } catch (err: any) {
        console.error('Worker chat API error:', err);
        return new Response(JSON.stringify({ error: err.message || 'Internal Server Error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // Static assets fallback (dist directory)
    try {
      return await env.ASSETS.fetch(request);
    } catch (e) {
      return new Response('Not Found', { status: 404 });
    }
  }
};
