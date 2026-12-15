import http from 'node:http';

/**
 * Minimal fake of the Telegram Bot API for tests: records every call and
 * answers like Telegram. Per-chat failures can be scripted with `failFor`.
 */
export async function startFakeTelegram() {
  const calls = [];
  const failures = new Map(); // chatId -> { error_code, description, parameters?, times? }
  let messageId = 1000;

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const method = req.url.split('/').pop();
      let body;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = { unparsed: raw };
      }
      calls.push({ method, body });

      const reply = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      };

      const failure = body.chat_id !== undefined ? failures.get(Number(body.chat_id)) : undefined;
      if (failure && method === 'sendMessage') {
        if (failure.times !== undefined && --failure.times <= 0) failures.delete(Number(body.chat_id));
        return reply(failure.error_code, { ok: false, error_code: failure.error_code, description: failure.description, parameters: failure.parameters });
      }

      switch (method) {
        case 'getMe':
          return reply(200, { ok: true, result: { id: 1234567890, is_bot: true, first_name: 'SAVDOX', username: 'savdox_test_bot' } });
        case 'sendMessage':
          messageId += 1;
          return reply(200, { ok: true, result: { message_id: messageId, date: 0, chat: { id: body.chat_id, type: 'private' }, text: body.text } });
        default:
          return reply(200, { ok: true, result: true });
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    apiRoot: `http://127.0.0.1:${port}`,
    calls,
    callsOf: (method) => calls.filter((c) => c.method === method),
    reset: () => {
      calls.length = 0;
      failures.clear();
    },
    failFor: (chatId, failure) => failures.set(Number(chatId), failure),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

let updateId = 1;
const from = (user) => ({ id: user.id, is_bot: false, first_name: user.first_name, language_code: user.language_code });

/** Builds a private-chat text message update. */
export function messageUpdate(user, text, { chatType = 'private' } = {}) {
  const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
  return {
    update_id: updateId++,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: chatType === 'private' ? { id: user.id, type: 'private', first_name: user.first_name } : { id: -100123, type: chatType, title: 'Group' },
      from: from(user),
      text,
      ...(entities && { entities }),
    },
  };
}

/** Builds a callback_query update (button press on a bot message). */
export function callbackUpdate(user, data) {
  return {
    update_id: updateId++,
    callback_query: {
      id: String(updateId),
      from: from(user),
      chat_instance: '1',
      data,
      message: { message_id: 555, date: 0, chat: { id: user.id, type: 'private' }, text: 'order' },
    },
  };
}
