const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'cld-v4-'));
process.env.HOME = sandbox;
process.env.USERPROFILE = sandbox;
process.env.NO_COLOR = '1';
process.env.OPENCODE_CONFIG_DIR = path.join(sandbox, '.config', 'opencode');
delete process.env.OPENCODE_CONFIG;
for (const name of ['OPENROUTER_API_KEY', 'OPENCODE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY',
  'XAI_API_KEY', 'LMSTUDIO_API_KEY']) delete process.env[name];

const cld = require('../main/cld.js');

const baseConfig = {
  version: 4,
  providers: {},
  activeProvider: '',
  model: '',
  modelName: '',
  contextLength: 8192,
  outputStyle: 'default',
  permissions: { allowDestructive: false, allowExternalPaths: false, autoApproveTools: [] },
};

function readlineWith(answer = 'y') {
  return { question(_prompt, callback) { callback(answer); } };
}

test('frontmatter parses folded, literal, list, and quoted values', () => {
  const folded = cld.parseFrontmatter(`---
name: Demo
description: >
  line one
  line two
allowed-tools:
  - Read
  - Write
argument-hint: "[path]"
---
Body $ARGUMENTS
`);
  assert.equal(folded.metadata.description, 'line one line two\n');
  assert.deepEqual(folded.metadata['allowed-tools'], ['Read', 'Write']);
  assert.equal(folded.metadata['argument-hint'], '[path]');
  assert.equal(folded.body.trim(), 'Body $ARGUMENTS');

  const literal = cld.parseFrontmatter('---\nbody: |\n  a\n  b\n---\nx');
  assert.equal(literal.metadata.body, 'a\nb\n');
});

test('OpenCode command files load and expand positional arguments', async () => {
  const commands = path.join(process.env.OPENCODE_CONFIG_DIR, 'command');
  fs.mkdirSync(commands, { recursive: true });
  fs.writeFileSync(path.join(commands, 'deploy.md'), '---\ndescription: Deploy app\n---\nDeploy to $1.');
  const found = cld.loadCommands().find(command => command.command === 'deploy');
  assert.ok(found);
  assert.equal(found.source, 'opencode');
  const messages = [{ role: 'system', content: 'system' }];
  const result = await cld.handleSlashCommand('deploy', ['/deploy', 'prod'], baseConfig, messages, readlineWith());
  assert.match(result.inject.content, /Deploy to prod\./u);
});

test('Azure OpenAI resource providers use deployment URLs and api-key headers', async () => {
  const provider = cld.normalizeProvider('azure', {
    type: 'openai-resource', resource: 'myres', deployment: 'gpt-4o', apiKey: 'azure-key', source: 'manual',
  });
  assert.equal(provider.baseURL, 'https://myres.openai.azure.com');
  assert.equal(provider.type, 'openai-resource');
  const originalFetch = global.fetch;
  let captured = null;
  global.fetch = async (url, options) => {
    captured = { url, options };
    return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
  };
  try {
    let text = '';
    for await (const chunk of cld.streamChat(provider, 'gpt-4o', {
      messages: [{ role: 'user', content: 'hi' }],
      config: { ...baseConfig, providers: { azure: provider }, activeProvider: 'azure', model: 'gpt-4o' },
    })) {
      text += chunk.choices?.[0]?.delta?.content || '';
    }
    assert.equal(text, 'ok');
    assert.match(captured.url, /^https:\/\/myres\.openai\.azure\.com\/openai\/deployments\/gpt-4o\/chat\/completions\?api-version=2024-10-21$/u);
    assert.equal(captured.options.headers['api-key'], 'azure-key');
    assert.equal(JSON.parse(captured.options.body).model, 'gpt-4o');
  } finally {
    global.fetch = originalFetch;
  }
});

test('free model listing filters paid, deprecated, and non-tool models', async () => {
  const cacheFile = path.join(sandbox, '.cld', 'cache', 'models-dev.json');
  const model = overrides => ({ id: 'x', name: 'X', cost: { input: 0, output: 0 }, limit: { context: 1000 }, status: 'active', tool_call: true, ...overrides });
  fs.writeFileSync(cacheFile, JSON.stringify({
    fetchedAt: new Date().toISOString(),
    data: {
      opencode: {
        name: 'OpenCode', env: ['OPENCODE_API_KEY'], api: 'https://opencode.ai/inference',
        models: {
          'free-one': model({ id: 'free-one', name: 'Free One' }),
          paid: model({ id: 'paid', cost: { input: 1, output: 2 } }),
          old: model({ id: 'old', status: 'deprecated' }),
          'no-tools': model({ id: 'no-tools', tool_call: false }),
        },
      },
    },
  }));
  const entries = await cld.listFreeModels({ ...baseConfig }, {});
  const ids = entries.map(entry => entry.id);
  assert.equal(ids.includes('free-one'), true);
  assert.equal(ids.includes('paid'), false);
  assert.equal(ids.includes('old'), false);
  assert.equal(ids.includes('no-tools'), false);
});

test('OpenCode sync imports providers and MCP, then removes managed leftovers', async () => {
  const openCodeConfig = path.join(process.env.OPENCODE_CONFIG_DIR, 'opencode.json');
  fs.mkdirSync(path.dirname(openCodeConfig), { recursive: true });
  const writeOpenCode = value => fs.writeFileSync(openCodeConfig, JSON.stringify(value));
  writeOpenCode({
    provider: {
      groq: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Groq',
        options: { baseURL: 'https://api.groq.com/openai/v1' },
        models: { 'llama-x': { name: 'Llama X' } },
      },
      custom: {
        options: { baseURL: 'https://custom.test/v1', apiKey: 'custom-secret' },
        models: { m1: { name: 'M1' } },
      },
    },
    mcp: {
      servers: {
        demo: { type: 'local', command: [process.execPath, 'server.js'], environment: { DEMO: '1' } },
        remote: { type: 'remote', url: 'https://example.test/mcp' },
      },
    },
  });

  const config = {
    ...baseConfig,
    providers: {
      manual: cld.normalizeProvider('manual', {
        type: 'openai-compatible',
        baseURL: 'https://manual.test/v1',
        apiKey: 'manual-key',
        source: 'manual',
        models: { mm: { name: 'MM' } },
      }),
    },
    activeProvider: 'manual',
    model: 'mm',
    modelName: 'MM',
  };
  const summary = await cld.syncOpenCode(config, { force: true });
  assert.equal(config.providers.groq.source, 'opencode');
  assert.equal(config.providers.custom.baseURL, 'https://custom.test/v1');
  assert.equal(config.providers.manual.apiKey, 'manual-key');
  assert.equal(config.mcp.demo.enabled, true);
  assert.equal(config.mcp.remote.remote, true);
  assert.equal(summary.added.includes('groq'), true);

  writeOpenCode({ provider: {}, mcp: { servers: {} } });
  await cld.syncOpenCode(config, { force: true });
  assert.equal(config.providers.groq, undefined);
  assert.equal(config.providers.custom, undefined);
  assert.ok(config.providers.manual);
});

test('tools fix literal replacement, root globs, 1-based reads, and mode preservation', async () => {
  const project = fs.mkdtempSync(path.join(sandbox, 'project-'));
  const previous = process.cwd();
  process.chdir(project);
  try {
    fs.writeFileSync('edit.txt', 'A & B\n');
    let result = await cld.executeTool('edit_file', { file_path: 'edit.txt', old_string: '&', new_string: '$&' }, baseConfig, readlineWith());
    assert.match(result, /Applied one exact edit/u);
    assert.equal(fs.readFileSync('edit.txt', 'utf8'), 'A $& B\n');

    fs.writeFileSync('lines.txt', 'one\ntwo\nthree\n');
    result = await cld.executeTool('read_file', { file_path: 'lines.txt', offset: 2, limit: 1 }, baseConfig, readlineWith());
    assert.match(result, /two/u);
    assert.doesNotMatch(result, /three/u);

    fs.writeFileSync('root.js', 'root\n');
    fs.mkdirSync('src');
    fs.writeFileSync(path.join('src', 'nested.js'), 'nested\n');
    result = await cld.executeTool('glob', { pattern: '**/*.js' }, baseConfig, readlineWith());
    assert.match(result, /root\.js/u);
    assert.match(result, /src\/nested\.js/u);

    fs.writeFileSync('run.sh', '#!/bin/sh\n', { mode: 0o755 });
    fs.chmodSync('run.sh', 0o755);
    cld.atomicWriteFile('run.sh', '#!/bin/sh\n# changed\n');
    assert.equal(fs.statSync('run.sh').mode & 0o777, 0o755);
  } finally {
    process.chdir(previous);
  }
});

test('history repair adds synthetic results for unfinished tool calls', () => {
  const repaired = cld.repairHistory([
    { role: 'assistant', content: null, tool_calls: [{ id: 'call_x', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
    { role: 'user', content: 'next' },
  ]);
  assert.equal(repaired.length, 3);
  assert.equal(repaired[1].role, 'tool');
  assert.equal(repaired[1].tool_call_id, 'call_x');
  assert.match(repaired[1].content, /missing/u);
});

test('checkpoints restore edited files and remove created files', async () => {
  const project = fs.mkdtempSync(path.join(sandbox, 'undo-'));
  const previous = process.cwd();
  process.chdir(project);
  try {
    fs.writeFileSync('kept.txt', 'original\n');
    await cld.executeTool('edit_file', { file_path: 'kept.txt', old_string: 'original', new_string: 'changed' }, baseConfig, readlineWith());
    await cld.executeTool('write_file', { file_path: 'new.txt', content: 'new\n' }, baseConfig, readlineWith());
    cld.commitSnapshot();
    const undone = cld.undoLastSnapshot(1);
    assert.equal(undone.ok, true);
    assert.equal(fs.readFileSync('kept.txt', 'utf8'), 'original\n');
    assert.equal(fs.existsSync('new.txt'), false);
  } finally {
    process.chdir(previous);
  }
});

test('MCP stdio servers register and execute tools', async () => {
  const server = path.join(sandbox, 'mcp-server.js');
  fs.writeFileSync(server, `let buffer='';
process.stdin.on('data', chunk => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf('\\n')) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    const send = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
    if (message.method === 'initialize') send({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'demo' } });
    else if (message.method === 'tools/list') send({ tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] });
    else if (message.method === 'tools/call') send({ content: [{ type: 'text', text: 'echo:' + ((message.params.arguments || {}).text || '') }] });
  }
});
`);
  const config = {
    ...baseConfig,
    mcp: { demo: { command: [process.execPath, server], env: {}, enabled: true, source: 'manual' } },
  };
  await cld.refreshMcpTools(config);
  assert.equal(cld.TOOLS.some(tool => tool.function.name === 'mcp_demo_echo'), true);
  const result = await cld.executeTool('mcp_demo_echo', { text: 'hi' }, config, readlineWith());
  assert.equal(result, 'echo:hi');
  cld.shutdownMcp();
});
