import type { Config } from '@netlify/functions';
import OpenAI from 'openai';

function reply(message: string, type = 'command', status = 200) {
  return Response.json({ message, type }, { status });
}

function builtIn(message: string, timeZone: unknown) {
  const prompt = message.toLowerCase().replace(/[.!?]+$/, '').trim();

  if (/^(clear chat|clear history|reset chat|new chat)$/.test(prompt)) {
    return reply('__CLEAR__', 'clear');
  }
  if (/^(hello|hi|hey|good morning|good afternoon|good evening)$/.test(prompt)) {
    return reply('Hi, I’m Aria. What can I help you with?');
  }
  if (/^(help|commands|what can you do)$/.test(prompt)) {
    return reply('Ask me a question, or try “What time is it?”, “What’s the date?”, “Tell me a joke”, or “Clear chat”. You can also use the microphone if your browser supports it.');
  }
  if (/^(joke|tell me a joke|say a joke)$/.test(prompt)) {
    return reply('Why do programmers prefer dark mode? Because light attracts bugs!');
  }

  const isTime = /^(time|current time|what time is it)$/.test(prompt);
  const isDate = /^(date|what day is it|what['’]s the date|what is the date|today['’]s date)$/.test(prompt);
  if (isTime || isDate) {
    const options: Intl.DateTimeFormatOptions = isTime ? { timeStyle: 'short' } : { dateStyle: 'full' };
    if (typeof timeZone === 'string' && timeZone.length < 100) options.timeZone = timeZone;
    const now = new Date();
    try {
      return reply(`It’s ${new Intl.DateTimeFormat('en', options).format(now)}.`);
    } catch {
      return reply('I couldn’t determine your time zone.');
    }
  }
}

export default async function handler(request: Request) {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  }

  const body = await request.json().catch(() => null);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 1000) return reply('Enter a message of 1–1,000 characters.', 'error', 400);

  const command = builtIn(message, body.timeZone);
  if (command) return command;

  const history: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (Array.isArray(body.history)) {
    for (const entry of body.history.slice(-8)) {
      if ((entry?.role === 'user' || entry?.role === 'assistant') && typeof entry.content === 'string') {
        history.push({ role: entry.role, content: entry.content.slice(0, 2000) });
      }
    }
  }

  try {
    const openai = new OpenAI();
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1-mini',
      max_completion_tokens: 400,
      messages: [
        { role: 'system', content: 'You are Aria, a helpful voice assistant. Give concise, conversational answers in plain text suitable for reading aloud. Do not claim access to live data or tools.' },
        ...history,
        { role: 'user', content: message },
      ],
    }, { timeout: 20000, maxRetries: 0 });

    const answer = completion.choices[0]?.message.content?.trim();
    if (answer) return reply(answer, 'ai');
  } catch {
    console.warn('Aria could not complete an AI reply.');
  }

  return reply('AI replies are unavailable right now. Please try again, or ask for the time or a joke.', 'error', 503);
}

export const config: Config = {
  path: '/api/chat',
  rateLimit: { windowLimit: 15, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
