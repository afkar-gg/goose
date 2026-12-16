process.env.AI_INFERENCE_ONLY_PROVIDERS = 'groq,gemini';
const test = require('node:test');
const assert = require('node:assert/strict');

const { BaseSkill } = require('../src/ai/skills/baseSkill');
const { SkillRegistry } = require('../src/ai/skills/skillRegistry');
const { DiscordContextSkill } = require('../src/ai/skills/discordContextSkill');
const { WeaoSkill } = require('../src/ai/skills/weaoSkill');
const { WebSearchSkill } = require('../src/ai/skills/webSearchSkill');
const { createDefaultSkillRegistry } = require('../src/ai/skills');
const { runSkillLoop } = require('../src/ai/skills/skillRunner');

test('BaseSkill validates name and description', () => {
  assert.throws(() => new BaseSkill({}), /name must be a non-empty string/);
  assert.throws(() => new BaseSkill({ name: 'test' }), /description must be a non-empty string/);

  const skill = new BaseSkill({
    name: 'test_tool',
    description: 'A test tool for testing',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
    },
  });

  assert.equal(skill.name, 'test_tool');
  assert.equal(skill.description, 'A test tool for testing');
  assert.deepEqual(skill.toOpenAiTool(), {
    type: 'function',
    function: {
      name: 'test_tool',
      description: 'A test tool for testing',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
        required: ['query'],
      },
    },
  });

  assert.rejects(async () => skill.execute(), /not implemented/);
});

test('SkillRegistry manages skill lifecycle and OpenAI tool generation', () => {
  const registry = new SkillRegistry();

  const mockSkill = new BaseSkill({
    name: 'ping_tool',
    description: 'Pings a target',
  });

  registry.register(mockSkill);
  assert.equal(registry.hasSkill('ping_tool'), true);
  assert.equal(registry.getSkill('ping_tool'), mockSkill);
  assert.equal(registry.listSkills().length, 1);

  // Duplicate registration error
  assert.throws(() => registry.register(mockSkill), /already registered/);

  const tools = registry.getOpenAiTools();
  assert.equal(tools.length, 1);
  assert.equal(tools[0].function.name, 'ping_tool');

  // Unregister
  assert.equal(registry.unregister('ping_tool'), true);
  assert.equal(registry.hasSkill('ping_tool'), false);
});

test('SkillRegistry enforces user permissions strictly', async () => {
  const registry = new SkillRegistry();

  class ModerationActionSkill extends BaseSkill {
    constructor() {
      super({
        name: 'mod_action',
        description: 'Requires mod permissions',
        requiredUserPermissions: ['BanMembers'],
      });
    }

    async execute() {
      return 'Banned successfully';
    }
  }

  registry.register(new ModerationActionSkill());

  // 1. Caller lacking permission
  const unprivilegedMember = {
    permissions: {
      has: (flag) => flag === 'ViewChannel',
    },
  };
  const unprivilegedResult = await registry.execute('mod_action', {}, { member: unprivilegedMember });
  assert.equal(unprivilegedResult.ok, false);
  assert.match(unprivilegedResult.output, /Permission denied/);

  // 2. Caller with Administrator bypass
  const adminMember = {
    permissions: {
      has: (flag) => flag === 'Administrator',
    },
  };
  const adminResult = await registry.execute('mod_action', {}, { member: adminMember });
  assert.equal(adminResult.ok, true);
  assert.equal(adminResult.output, 'Banned successfully');
});

test('SkillRegistry handles execution timeouts and truncation', async () => {
  const registry = new SkillRegistry();

  class SlowSkill extends BaseSkill {
    constructor() {
      super({ name: 'slow_skill', description: 'Sleeps' });
    }

    async execute() {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return 'done';
    }
  }

  class LongOutputSkill extends BaseSkill {
    constructor() {
      super({ name: 'long_output', description: 'Generates long text' });
    }

    async execute() {
      return 'A'.repeat(500);
    }
  }

  registry.register(new SlowSkill());
  registry.register(new LongOutputSkill());

  // Timeout check
  const timeoutResult = await registry.execute('slow_skill', {}, {}, { timeoutMs: 50 });
  assert.equal(timeoutResult.ok, false);
  assert.match(timeoutResult.output, /timed out/);

  // Output truncation check
  const truncResult = await registry.execute('long_output', {}, {}, { maxOutputChars: 100 });
  assert.equal(truncResult.ok, true);
  assert.match(truncResult.output, /\[Output truncated\]/);
});

test('DiscordContextSkill inspects channels, members, and messages safely', async () => {
  const skill = new DiscordContextSkill();

  const mockChannel = {
    id: '123456',
    name: 'general',
    type: 0,
    topic: 'Chatting about code',
    nsfw: false,
    rateLimitPerUser: 5,
    parent: { name: 'Text Channels' },
    messages: {
      fetch: async () => new Map([
        ['m1', { author: { username: 'alice' }, content: 'hello everyone', cleanContent: 'hello everyone' }],
        ['m2', { author: { username: 'bob' }, content: 'hey alice', cleanContent: 'hey alice' }],
      ]),
    },
    permissionsFor: (member) => ({
      has: (perm) => member.allowedPerms.includes(perm),
    }),
  };

  const mockMember = {
    id: 'u1',
    displayName: 'AliceInWonderland',
    user: { tag: 'alice#0001', username: 'alice', bot: false, createdAt: new Date('2024-01-01') },
    joinedAt: new Date('2024-02-01'),
    roles: {
      cache: new Map([
        ['r1', { name: '@everyone' }],
        ['r2', { name: 'VIP' }],
      ]),
    },
    allowedPerms: ['ViewChannel', 'ReadMessageHistory'],
  };

  const mockGuild = {
    ownerId: 'u1',
    channels: { cache: new Map([['123456', mockChannel]]) },
    members: { fetch: async (id) => (id === 'u1' ? mockMember : null) },
  };

  const context = {
    guild: mockGuild,
    channel: mockChannel,
    member: mockMember,
  };

  // Inspect channel
  const channelRes = await skill.execute({ target: 'channel' }, context);
  assert.equal(channelRes.name, 'general');
  assert.equal(channelRes.topic, 'Chatting about code');

  // Inspect member
  const memberRes = await skill.execute({ target: 'member', user_id: 'u1' }, context);
  assert.equal(memberRes.displayName, 'AliceInWonderland');
  assert.deepEqual(memberRes.roles, ['VIP']);
  assert.equal(memberRes.isOwner, true);

  // Inspect messages with valid permissions
  const messagesRes = await skill.execute({ target: 'messages', limit: 2 }, context);
  assert.equal(messagesRes.messageCount, 2);
  assert.match(messagesRes.messages[0], /\[bob\]: hey alice/);

  assert.match(await skill.execute({ target: 'messages', channel_id: 'other' }, context), /Permission denied/);
  assert.match(await skill.execute({ target: 'messages' }, { ...context, member: null }), /Permission denied/);

  // Inspect messages when lacking ReadMessageHistory
  mockMember.allowedPerms = ['ViewChannel']; // lacks ReadMessageHistory
  const deniedRes = await skill.execute({ target: 'messages' }, context);
  assert.match(deniedRes, /Permission denied/);
});

test('WeaoSkill looks up live executor status on demand', async () => {
  const fakeExploits = [
    {
      title: 'Solara',
      updateStatus: true,
      free: true,
      uncPercentage: 85,
      version: '1.2.3',
      updatedDate: '2026-09-01',
    },
    {
      title: 'Wave',
      updateStatus: false,
      free: false,
      price: '$10',
      uncPercentage: 99,
      version: '2.0.0',
    },
  ];

  const skill = new WeaoSkill({
    fetchAllExploits: async () => fakeExploits,
    buildExecutorTrackerSummary: () => 'Summary: Solara (Updated), Wave (Outdated)',
  });

  // Query specific executor
  const solaraResult = await skill.execute({ executor_name: 'solara' });
  assert.match(solaraResult, /Solara: Updated, v1.2.3, Free, 85% UNC/);

  // Query non-existent executor
  const unknownResult = await skill.execute({ executor_name: 'nonexistent' });
  assert.match(unknownResult, /No executor matching "nonexistent" was found/);

  // Query general overview
  const generalResult = await skill.execute({});
  assert.match(generalResult, /Summary: Solara/);
});

test('WeaoSkill recommends the best live executors in a readable summary', async () => {
  const fakeExploits = [
    {
      title: 'Potassium',
      extype: 'wexecutor',
      platform: 'Windows',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 99,
      version: '2.4.8',
      updatedDate: '09/10/2026 at 11:48 PM UTC',
      url: 'https://www.potassium.pro/',
    },
    {
      title: 'Madium',
      extype: 'wexecutor',
      platform: 'Windows',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 98,
      version: '1.9.1',
      updatedDate: '09/08/2026 at 9:14 PM UTC',
      url: 'https://getmadium.net/',
    },
    {
      title: 'Photon',
      extype: 'wexternal',
      platform: 'Windows',
      updateStatus: true,
      detected: false,
      free: false,
      uncPercentage: null,
      version: '6.8',
      updatedDate: '09/10/2026 at 6:05 AM UTC',
      url: 'https://photons.solutions/',
    },
  ];

  const skill = new WeaoSkill({
    fetchAllExploits: async () => fakeExploits,
  });

  const result = await skill.execute({ executor_name: 'recommend me windows internal executors' });

  assert.match(result, /Best current picks/i);
  assert.match(result, /Potassium/i);
  assert.match(result, /Madium/i);
  assert.match(result, /UNC 99%/i);
  assert.match(result, /https:\/\/www\.potassium\.pro\//i);
});

test('WeaoSkill keeps mobile executor requests on mobile rows instead of falling back to PC executors', async () => {
  const fakeExploits = [
    {
      title: 'Aries Mobile',
      extype: 'aexecutor',
      platform: 'Android',
      updateStatus: true,
      detected: true,
      free: true,
      uncPercentage: 96,
      updatedDate: '09/12/2026 at 10:00 PM UTC',
      url: 'https://aries-mobile.example/',
    },
    {
      title: 'Delta',
      extype: 'iexecutor',
      platform: 'iOS',
      updateStatus: true,
      detected: true,
      free: true,
      uncPercentage: 99,
      updatedDate: '09/11/2026 at 08:00 PM UTC',
      url: 'https://delta-ios.example/',
    },
    {
      title: 'MacSploit',
      extype: 'mexecutor',
      platform: 'Mac',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 99,
      updatedDate: '09/10/2026 at 11:48 PM UTC',
      url: 'https://www.macsploit.example/',
    },
    {
      title: 'Potassium',
      extype: 'wexecutor',
      platform: 'Windows',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 99,
      updatedDate: '09/10/2026 at 11:48 PM UTC',
      url: 'https://www.potassium.pro/',
    },
  ];

  const skill = new WeaoSkill({
    fetchAllExploits: async () => fakeExploits,
  });

  const mobileResult = await skill.execute({ executor_name: 'recommend me mobile executors' });
  const iosResult = await skill.execute({ executor_name: 'recommend me ios executors' });

  assert.match(mobileResult, /Best current mobile picks:/i);
  assert.match(mobileResult, /Aries Mobile/i);
  assert.doesNotMatch(mobileResult, /Potassium/i);
  assert.doesNotMatch(mobileResult, /MacSploit/i);
  assert.match(mobileResult, /Android/i);

  assert.match(iosResult, /Best current iOS picks:/i);
  assert.match(iosResult, /Delta/i);
  assert.doesNotMatch(iosResult, /Potassium/i);
  assert.doesNotMatch(iosResult, /Isaeva/i);
});

test('WeaoSkill does not fall back to Windows when a generic mobile request has no mobile rows', async () => {
  const fakeExploits = [
    {
      title: 'Isaeva',
      extype: 'wexecutor',
      platform: 'Windows',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 99,
      updatedDate: '09/10/2026 at 11:48 PM UTC',
      url: 'https://isaeva.xyz/',
    },
    {
      title: 'Madium',
      extype: 'wexecutor',
      platform: 'Windows',
      updateStatus: true,
      detected: true,
      free: false,
      uncPercentage: 98,
      updatedDate: '09/08/2026 at 9:14 PM UTC',
      url: 'https://getmadium.net/',
    },
  ];

  const skill = new WeaoSkill({
    fetchAllExploits: async () => fakeExploits,
  });

  const result = await skill.execute({ executor_name: 'hi please recommend mobile executors' });

  assert.match(result, /I don't see any live Android or iOS executor rows on WEAO right now/i);
  assert.doesNotMatch(result, /Isaeva/i);
  assert.doesNotMatch(result, /Madium/i);
});

test('WebSearchSkill searches and fetches web pages safely', async () => {
  const skill = new WebSearchSkill({
    performWebSearch: async (q) => [
      { title: `Result for ${q}`, url: 'https://example.com/info', snippet: 'Example snippet' },
    ],
    fetchWebPageText: async (u) => `Page text from ${u}`,
  });

  // Search query
  const searchRes = await skill.execute({ query: 'discord bots' });
  assert.match(searchRes, /Result for discord bots/);
  assert.match(searchRes, /https:\/\/example.com\/info/);

  // Direct URL fetch
  const directRes = await skill.execute({ url: 'https://example.com/doc' });
  assert.match(directRes, /Page text from https:\/\/example.com\/doc/);

  // SSRF attempt blocked
  const ssrfRes = await skill.execute({ url: 'http://127.0.0.1:8080/admin' });
  assert.match(ssrfRes, /restricted for security reasons/);
});

test('WebSearchSkill reports publication dates and warns when results are undated', async () => {
  const dated = new WebSearchSkill({
    performWebSearch: async () => [
      {
        title: 'Fresh Result',
        url: 'https://example.com/fresh',
        snippet: 'Fresh snippet',
        publishedAt: '2026-09-01T00:00:00.000Z',
      },
      {
        title: 'Stale Result',
        url: 'https://example.com/stale',
        snippet: 'Stale snippet',
        publishedAt: null,
      },
    ],
  });

  const out = await dated.execute({ query: 'player count' });
  assert.match(out, /2026-09-01T00:00:00\.000Z/);
  assert.match(out, /UNKNOWN, treat as possibly outdated/);
});

test('WebSearchSkill forbids deflecting the search back to the user', async () => {
  const skill = new WebSearchSkill({ performWebSearch: async () => [] });

  const description = skill.description.toLowerCase();
  assert.match(description, /must call this tool/);
  assert.match(description, /never tell the user to search/);
  assert.match(description, /never answer a question like/);

  const empty = await skill.execute({ query: 'roblox player count' });
  assert.match(empty, /could not verify/i);
  assert.match(empty, /do not suggest the user search/i);
});

test('WebSearchSkill tells the model not to fall back to memory when the lookup fails', async () => {
  const skill = new WebSearchSkill({
    performWebSearch: async () => {
      throw new Error('HTTP 500');
    },
  });

  const out = await skill.execute({ query: 'current price' });
  assert.match(out, /HTTP 500/);
  assert.match(out, /do not answer from memory/i);
});

test('WebSearchSkill respects a server-level disable setting', async () => {
  let searched = false;
  const skill = new WebSearchSkill({
    performWebSearch: async () => {
      searched = true;
      return [];
    },
  });

  const result = await skill.execute(
    { query: 'latest news' },
    { guild: { id: 'guild-1' }, webSearchEnabled: false },
  );

  assert.match(result, /disabled for this server/i);
  assert.equal(searched, false);
});

test('createDefaultSkillRegistry populates default bot skills', () => {
  const registry = createDefaultSkillRegistry();
  assert.equal(registry.hasSkill('discord_inspect'), true);
  assert.equal(registry.hasSkill('weao_executor_status'), true);
  assert.equal(registry.hasSkill('web_search'), true);
});

test('runSkillLoop executes single turn when no tool calls requested', async () => {
  const registry = new SkillRegistry();
  registry.register(new BaseSkill({ name: 'mock_tool', description: 'Mock tool' }));

  let callCount = 0;
  const mockChatCompletion = async () => {
    callCount += 1;
    return 'Hello from model!';
  };

  const result = await runSkillLoop({
    messages: [{ role: 'user', content: 'Hi' }],
    chatCompletionFn: mockChatCompletion,
    skillRegistry: registry,
  });

  assert.equal(result.text, 'Hello from model!');
  assert.equal(result.steps, 1);
  assert.equal(result.toolCallsExecuted, 0);
  assert.equal(callCount, 1);
});

test('runSkillLoop executes multi-turn tool calling agent loop', async () => {
  const registry = new SkillRegistry();

  class CalcSkill extends BaseSkill {
    constructor() {
      super({
        name: 'calculate',
        description: 'Adds numbers',
        parameters: {
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number' } },
        },
      });
    }

    async execute(args) {
      return `Result is ${Number(args.a) + Number(args.b)}`;
    }
  }

  registry.register(new CalcSkill());

  let turn = 0;
  const mockChatCompletion = async ({ messages, tools }) => {
    turn += 1;
    if (turn === 1) {
      assert.ok(Array.isArray(tools));
      return {
        text: 'Let me calculate that.',
        tool_calls: [
          {
            id: 'call_calc_1',
            function: {
              name: 'calculate',
              arguments: JSON.stringify({ a: 15, b: 27 }),
            },
          },
        ],
      };
    }
    // Turn 2: verify tool result was appended
    const lastMsg = messages[messages.length - 1];
    assert.equal(lastMsg.role, 'tool');
    assert.equal(lastMsg.tool_call_id, 'call_calc_1');
    assert.match(lastMsg.content, /Result is 42/);

    return 'The calculation result is 42.';
  };

  const toolStarted = [];
  const toolEnded = [];

  const result = await runSkillLoop({
    messages: [{ role: 'user', content: 'What is 15 + 27?' }],
    chatCompletionFn: mockChatCompletion,
    skillRegistry: registry,
    onToolStart: (name) => toolStarted.push(name),
    onToolEnd: (name) => toolEnded.push(name),
  });

  assert.equal(result.text, 'The calculation result is 42.');
  assert.equal(result.steps, 2);
  assert.equal(result.toolCallsExecuted, 1);
  assert.deepEqual(toolStarted, ['calculate']);
  assert.deepEqual(toolEnded, ['calculate']);
});

test('runSkillLoop recovers when the final no-tools call is rejected for a trailing tool-call attempt', async () => {
  // Regression test: some providers reject the whole generation if the model
  // tries to call a tool while `tools` was omitted (tool_choice: "none").
  // The final step of runSkillLoop deliberately omits `tools`; this verifies
  // that a rejection there is retried WITH tools instead of crashing.
  const registry = new SkillRegistry();

  class CalcSkill extends BaseSkill {
    constructor() {
      super({
        name: 'calculate',
        description: 'Adds numbers',
        parameters: {
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number' } },
        },
      });
    }

    async execute(args) {
      return `Result is ${Number(args.a) + Number(args.b)}`;
    }
  }

  registry.register(new CalcSkill());

  let turn = 0;
  const mockChatCompletion = async ({ tools }) => {
    turn += 1;
    if (turn === 1) {
      return {
        text: 'Let me calculate that.',
        tool_calls: [
          {
            id: 'call_calc_1',
            function: { name: 'calculate', arguments: JSON.stringify({ a: 1, b: 2 }) },
          },
        ],
      };
    }
    if (turn === 2) {
      // Final step, tools omitted per current runSkillLoop behavior — this is
      // where a real provider would reject if the model tried another tool call.
      assert.equal(tools, undefined);
      throw new Error('Tool choice is none, but model called a tool');
    }
    // Retry attempt: tools should be present this time.
    assert.ok(Array.isArray(tools));
    return 'The calculation result is 3.';
  };

  const originalConsoleError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await runSkillLoop({
      messages: [{ role: 'user', content: 'What is 1 + 2?' }],
      chatCompletionFn: mockChatCompletion,
      skillRegistry: registry,
      maxSteps: 1,
    });
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(result.text, 'The calculation result is 3.');
  assert.equal(turn, 3);
});

test('runSkillLoop returns a graceful fallback if both the final call and its retry fail', async () => {
  const registry = new SkillRegistry();

  class CalcSkill extends BaseSkill {
    constructor() {
      super({ name: 'calculate', description: 'Adds numbers', parameters: { type: 'object', properties: {} } });
    }

    async execute() {
      return 'Result is 3';
    }
  }
  registry.register(new CalcSkill());

  let turn = 0;
  const mockChatCompletion = async () => {
    turn += 1;
    if (turn === 1) {
      return {
        text: '',
        tool_calls: [{ id: 'call_1', function: { name: 'calculate', arguments: '{}' } }],
      };
    }
    throw new Error('provider unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await runSkillLoop({
      messages: [{ role: 'user', content: 'What is 1 + 2?' }],
      chatCompletionFn: mockChatCompletion,
      skillRegistry: registry,
      maxSteps: 1,
    });
  } finally {
    console.error = originalConsoleError;
  }

  assert.match(result.text, /hit an error|try again/i);
  assert.equal(result.error, 'provider unavailable');
});

test('groqChatCompletion extracts tool_calls when returned', async () => {
  const { groqChatCompletion } = require('../src/services/groqService');
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, options) => {
      const payload = JSON.parse(options.body);
      assert.ok(Array.isArray(payload.tools));
      return {
        ok: true,
        text: async () => JSON.stringify({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: 'Checking info',
                tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'discord_inspect', arguments: '{}' } }],
              },
            },
          ],
        }),
      };
    };

    const res = await groqChatCompletion({
      apiKey: 'test-key',
      messages: [{ role: 'user', content: 'test' }],
      tools: [{ type: 'function', function: { name: 'discord_inspect' } }],
    });

    assert.equal(typeof res, 'object');
    assert.equal(res.text, 'Checking info');
    assert.equal(res.tool_calls.length, 1);
    assert.equal(res.tool_calls[0].id, 'call_1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('geminiChatCompletion extracts tool_calls when returned', async () => {
  const { geminiChatCompletion } = require('../src/services/geminiChatService');
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
      assert.equal(options.redirect, 'error');
      const payload = JSON.parse(options.body);
      assert.ok(Array.isArray(payload.tools));
      return {
        ok: true,
        text: async () => JSON.stringify({
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [{ id: 'call_gemini_1', type: 'function', function: { name: 'weao_executor_status', arguments: '{}' } }],
              },
            },
          ],
        }),
      };
    };

    const res = await geminiChatCompletion({
      apiKey: 'AQ.' + 'x'.repeat(30),
      model: 'gemini-3.6-flash',
      messages: [{ role: 'user', content: 'test' }],
      tools: [{ type: 'function', function: { name: 'weao_executor_status' } }],
    });

    assert.equal(typeof res, 'object');
    assert.equal(res.tool_calls.length, 1);
    assert.equal(res.tool_calls[0].id, 'call_gemini_1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('runSkillLoop adds a tool use policy so skills run without being asked', async () => {
  const { runSkillLoop, buildToolUsePolicy } = require('../src/ai/skills/skillRunner');
  const tools = [{ type: 'function', function: { name: 'web_search' } }, { type: 'function', function: { name: 'weao_executor_status' } }];
  const policy = buildToolUsePolicy(tools);
  assert.match(policy, /does not need to ask/);
  assert.match(policy, /web_search: anything current/);
  assert.match(policy, /weao_executor_status/);

  let sentMessages = null;
  await runSkillLoop({
    messages: [{ role: 'system', content: 'base rules' }, { role: 'user', content: 'hi' }],
    chatCompletionFn: async ({ messages }) => { sentMessages = messages; return 'ok'; },
    skillRegistry: { getOpenAiTools: () => tools },
  });
  assert.equal(sentMessages.filter((message) => message.role === 'system').length, 1);
  assert.match(sentMessages[0].content, /^base rules\n\nTool use:/);
});
