// aiService.ts
/// <reference types="vite/client" />
import { auth } from './firebase';

/**
 * AI features via the Cloudflare Worker (`POST {VITE_WORKER_URL}/ai`).
 *
 * The Gemini API key lives ONLY in the Worker as a secret — it is never shipped to the
 * browser. The Worker checks the user's Firebase login, enforces per-role daily quotas
 * (free Gemini tier has a daily cap) and forwards the prompt to Gemini.
 *
 * If the Worker isn't configured, is unreachable, or the user's daily quota is used up,
 * every method falls back to the built-in template responses so the UI never breaks.
 */

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');
const MAX_PROMPT_CHARS = 8000;

export class AIQuotaError extends Error {
    constructor(message: string, public readonly remaining = 0) {
        super(message);
        this.name = 'AIQuotaError';
    }
}

export interface AIUsage {
    used: number;
    limit: number;
    remaining: number;
}

let lastUsage: AIUsage | null = null;

class AIService {
    /** True when the Worker is configured (AI requests can be made). */
    isAvailable(): boolean {
        return !!WORKER_URL;
    }

    /** Latest quota info returned by the Worker (null until the first AI call). */
    getLastUsage(): AIUsage | null {
        return lastUsage;
    }

    /** Send a prompt to Gemini through the Worker. Throws on failure. */
    private async callWorker(prompt: string, options: { json?: boolean; feature?: string } = {}): Promise<string> {
        if (!WORKER_URL) throw new Error('AI is not configured (VITE_WORKER_URL missing).');
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in to use AI features.');
        const token = await user.getIdToken();

        const res = await fetch(`${WORKER_URL}/ai`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                prompt: prompt.slice(0, MAX_PROMPT_CHARS),
                json: !!options.json,
                feature: options.feature || 'general',
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (data?.usage) lastUsage = data.usage as AIUsage;
        if (res.status === 429) {
            throw new AIQuotaError(data?.error || 'Daily AI limit reached. It resets at midnight.', 0);
        }
        if (!res.ok) throw new Error(data?.error || `AI request failed (${res.status})`);
        return String(data.text || '');
    }

    /**
     * Generates a free-form chat response from Gemini.
     * Incorporates platform context (active club events, role, etc.).
     */
    async generateChatResponse(message: string, context?: {
        userRole?: string;
        activeClubName?: string;
        recentEvents?: string[];
        memberCount?: number;
        upcomingEventsList?: any[];
        upcomingEventsText?: string;
    }): Promise<string> {
        if (!this.isAvailable()) {
            return this.getMockResponse(message, context);
        }

        const systemInstruction = `
You are the official ClubConnect AI Assistant (Gemini Assistant).
Your job is to help university students, club officers, and administrators manage, discover, and organize campus clubs and events.
Provide friendly, professional, and actionable answers. Use markdown format.
Current user context:
- User Role: ${context?.userRole || 'Student'}
- Managed Club: ${context?.activeClubName || 'None'}
- Club Member Count: ${context?.memberCount || 'N/A'}
- Recent Club Events: ${context?.recentEvents?.join(', ') || 'None'}
- Upcoming Events List: ${context?.upcomingEventsText || 'None'}

If the user asks to create an event, club, or engagement (for example, "create me an event engagement for the next upcoming event" or "create an event named Tech Talk"), you MUST generate the details and append a JSON block at the very end of your response inside a markdown code block labeled \`json-action\` like:
\`\`\`json-action
{
  "action": "fill-form",
  "formType": "club" | "event" | "engagement",
  "data": {
    // for club: name, description, category
    // for event: name, description, location
    // for engagement: type (POLL, SURVEY, CHALLENGE, or DISCUSSION), title, description, pollOptions (string[] if type is POLL, e.g. ["Option A", "Option B"])
  }
}
\`\`\`
For "engagement for the next upcoming event", look at the "Upcoming Events List" provided in the context, choose the next one chronologically, and design a highly relevant poll or discussion topic about it.
Keep answers concise.
Never ask for or repeat personal data such as phone numbers or college IDs.
        `;

        try {
            return await this.callWorker(`${systemInstruction}\n\nUser Question: ${message}`, { feature: 'assistant' });
        } catch (err: any) {
            console.error('AI assistant error:', err);
            const note = err instanceof AIQuotaError
                ? `\n\n> ⏳ *${err.message} Showing a template answer instead.*`
                : '\n\n> ⚠️ *AI is temporarily unavailable. Showing a template answer instead.*';
            return this.getMockResponse(message, context) + note;
        }
    }

    /**
     * Suggests event title, description, tags, and locations based on a prompt.
     */
    async generateEventSuggestions(theme: string): Promise<{
        title: string;
        description: string;
        tags: string[];
        location: string;
        pitch: string;
    }> {
        const fallback = {
            title: `${theme} Workshop & Hackathon`,
            description: `### About the Event\nJoin us for an exciting session focused on **${theme}**! Whether you are a beginner or an expert, you will learn the fundamentals and build projects with peer mentorship.\n\n### Schedule\n- 10:00 AM: Keynote & Setup\n- 11:30 AM: Collaborative Hackathon Session\n- 04:00 PM: Project Demos & Networking`,
            tags: [theme.split(' ')[0] || 'Technology', 'Workshop', 'Hackathon'],
            location: 'Main Engineering Building, Hall C',
            pitch: `Hands-on ${theme} session with peers. Great for beginners and experts alike.`,
        };
        if (!this.isAvailable()) return fallback;

        const prompt = `
Generate a structured club event suggestions JSON object matching this theme: "${theme}".
The output JSON MUST follow this exact TypeScript shape:
{
  "title": string,
  "description": string (rich markdown formatted text),
  "tags": string[] (up to 3 tags),
  "location": string,
  "pitch": string (one sentence, max 20 words, telling a student why they should attend)
}
        `;
        try {
            const text = await this.callWorker(prompt, { json: true, feature: 'event-writer' });
            const parsed = JSON.parse(text);
            return {
                title: String(parsed.title || fallback.title),
                description: String(parsed.description || fallback.description),
                tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 3).map(String) : fallback.tags,
                location: String(parsed.location || fallback.location),
                pitch: String(parsed.pitch || '').slice(0, 160),
            };
        } catch (err) {
            console.error('Error generating event suggestion:', err);
            return fallback;
        }
    }

    /**
     * Suggests multiple-choice poll options.
     */
    async generatePollOptions(question: string): Promise<string[]> {
        const fallback = [
            'Saturday Morning (10 AM)',
            'Saturday Afternoon (2 PM)',
            'Sunday Afternoon (1 PM)',
            'Weekday Evening (6 PM)'
        ];
        if (!this.isAvailable()) return fallback;

        const prompt = `
For the following poll question: "${question}", generate exactly 4 professional, multiple-choice options.
The output MUST be a JSON array of 4 strings. Example: ["Option 1", "Option 2", "Option 3", "Option 4"].
        `;
        try {
            const text = await this.callWorker(prompt, { json: true, feature: 'poll' });
            const parsed = JSON.parse(text);
            return Array.isArray(parsed) && parsed.length > 0 ? parsed.slice(0, 6).map(String) : fallback;
        } catch (err) {
            console.error('Error generating poll options:', err);
            return fallback;
        }
    }

    /**
     * Generic text helper for other AI features (announcement drafts, club descriptions,
     * feedback summaries, certificate wording). Returns null on failure so callers can
     * keep the user's own text.
     */
    async generateText(prompt: string, feature: string): Promise<string | null> {
        if (!this.isAvailable()) return null;
        try {
            return await this.callWorker(prompt, { feature });
        } catch (err) {
            console.error(`AI ${feature} error:`, err);
            return null;
        }
    }

    private getMockResponse(message: string, context?: any): string {
        const lower = message.toLowerCase();
        
        if (lower.includes('engagement') && (lower.includes('upcoming') || lower.includes('event'))) {
            const nextEventName = context?.upcomingEventsList?.[0]?.name || 'Annual Hackathon';
            return `### 📊 Creating Engagement for Upcoming Event:
I have generated a Quick Poll for your next upcoming event: **${nextEventName}**.

Here are the details populated:
- **Type**: Quick Poll
- **Title**: What topic are you most excited to learn about for the upcoming ${nextEventName}?
- **Options**: Technical Deep Dive, Career Path Panel, Live Code-along Session, Q&A with Alumni

*I've loaded this into the creation form! You have been navigated to the creation panel. Review and press Create.*

\`\`\`json-action
{
  "action": "fill-form",
  "formType": "engagement",
  "data": {
    "type": "POLL",
    "title": "What topic are you most excited to learn about for the upcoming event?",
    "description": "Poll to gather preferences for the next scheduled club session.",
    "pollOptions": ["Technical Deep Dive", "Career Path Panel", "Live Code-along Session", "Q&A with Alumni"]
  }
}
\`\`\`
`;
        }

        if (lower.includes('create a club') || lower.includes('create new club') || lower.includes('create club')) {
            return `### 👥 Generating Club:
I have conceptualized a new club for you.

\`\`\`json-action
{
  "action": "fill-form",
  "formType": "club",
  "data": {
    "name": "Robotics & IoT Club",
    "description": "A collaborative club for designing, building, and programming robotics systems and internet-of-things devices.",
    "category": "Technical"
  }
}
\`\`\`
`;
        }

        if (lower.includes('create an event') || lower.includes('create event')) {
            return `### 📅 Generating Event:
I have conceptualized a new event for you.

\`\`\`json-action
{
  "action": "fill-form",
  "formType": "event",
  "data": {
    "name": "AI & Future of Tech Guest Lecture",
    "description": "An interactive guest lecture exploring generative AI models, engineering pipelines, and future directions.",
    "location": "Main Auditorium"
  }
}
\`\`\`
`;
        }

        if (lower.includes('hackathon') || lower.includes('event idea') || lower.includes('suggest event')) {
            return `### 💡 AI Event Ideas for ${context?.activeClubName || 'your club'}:

1. **AI Innovation Challenge**: A weekend coding marathon solving university workflow problems.
2. **Tech & Pizza Networking Night**: Invite alumni and local tech companies to network with students.
3. **Introduction to UI/UX Workshop**: A hands-on design sprint to prototype mobile apps.`;
        }

        if (lower.includes('announcement') || lower.includes('write welcome')) {
            return `### 📢 AI Announcement Draft:

> **Subject:** Welcome to the new semester with ${context?.activeClubName || 'our Club'}! 🚀
> 
> Welcome to all our new and returning members! We have an exciting lineup of events, workshops, and guest lectures planned for you this term.
> Make sure to check the dashboard calendar and register for our upcoming sessions!
>
> Best regards,  
> **Executive Board** `;
        }

        return `### Hello! I am the ClubConnect Gemini Assistant. 🌟

I can help you:
- Auto-fill creation forms (try asking: "*create me an event engagement for the next upcoming event*")
- Brainstorm club event ideas (try asking: "*suggest event ideas*")
- Write announcements and emails (try asking: "*write a welcome announcement*")`;
    }
}

export const aiService = new AIService();
