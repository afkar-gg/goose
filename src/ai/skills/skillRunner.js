const DEFAULT_MAX_STEPS = 3;

const TOOL_USE_HINTS = {
  web_search: 'anything current or time sensitive: news, prices, scores, stats, versions, releases, or people and events you are not sure about',
  weao_executor_status: 'any Roblox executor name, or whether an executor works, is detected, or got updated',
  discord_inspect: 'this server, a channel, a member and their roles, or what was said recently in the chat',
};

function buildToolUsePolicy(tools = []) {
  const lines = tools
    .map((tool) => tool?.function?.name)
    .filter((name) => TOOL_USE_HINTS[name])
    .map((name) => `- ${name}: ${TOOL_USE_HINTS[name]}`);
  if (lines.length === 0) return '';
  return [
    'Tool use: call a tool yourself whenever it makes the answer more accurate. The user does not need to ask for it, never ask them to, and never name the tool in your reply.',
    ...lines,
    'If a tool fails or finds nothing, say you could not check it instead of guessing.',
  ].join('\n');
}

function withToolUsePolicy(messages, tools) {
  const policy = buildToolUsePolicy(tools);
  if (!policy) return [...messages];
  const [first, ...rest] = messages;
  if (first?.role === 'system') {
    return [{ ...first, content: `${first.content || ''}\n\n${policy}`.trim() }, ...rest];
  }
  return [{ role: 'system', content: policy }, ...messages];
}

function logSkillRunnerEvent(event, details, logger) {
  // Always surface this so VPS logs show it even when no `logger` is wired up.
  console.error(`[skill-runner] ${event}`, details);
  if (typeof logger === 'function') {
    try {
      logger(event, details);
    } catch {
      // Ignore external logger errors.
    }
  }
}

async function runSkillLoop({
  messages = [],
  chatCompletionFn,
  completionOptions = {},
  skillRegistry,
  context = {},
  maxSteps = DEFAULT_MAX_STEPS,
  onToolStart = null,
  onToolEnd = null,
  logger = null,
}) {
  if (typeof chatCompletionFn !== 'function') {
    throw new Error('chatCompletionFn must be a callable function');
  }

  const tools = skillRegistry && typeof skillRegistry.getOpenAiTools === 'function'
    ? skillRegistry.getOpenAiTools()
    : [];
  const currentMessages = tools.length > 0 ? withToolUsePolicy(messages, tools) : [...messages];

  if (!tools || tools.length === 0) {
    const rawResult = await chatCompletionFn({
      ...completionOptions,
      messages: currentMessages,
    });
    const text = typeof rawResult === 'object' ? String(rawResult.text || '') : String(rawResult || '');
    return {
      text,
      steps: 1,
      toolCallsExecuted: 0,
      messages: currentMessages,
    };
  }

  let toolCallsExecuted = 0;
  const safeMaxSteps = Math.max(1, Math.min(5, Number(maxSteps) || DEFAULT_MAX_STEPS));

  for (let step = 1; step <= safeMaxSteps; step += 1) {
    const res = await chatCompletionFn({
      ...completionOptions,
      messages: currentMessages,
      tools,
    });

    if (typeof res === 'string') {
      return {
        text: res,
        steps: step,
        toolCallsExecuted,
        messages: currentMessages,
      };
    }

    const toolCalls = Array.isArray(res?.tool_calls) && res.tool_calls.length > 0 ? res.tool_calls : null;
    if (!toolCalls) {
      return {
        text: String(res?.text || ''),
        steps: step,
        toolCallsExecuted,
        messages: currentMessages,
      };
    }

    currentMessages.push({
      role: 'assistant',
      content: res.text || null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const toolName = tc?.function?.name || '';
      let parsedArgs = {};
      try {
        parsedArgs = typeof tc.function?.arguments === 'string'
          ? JSON.parse(tc.function.arguments)
          : (tc.function?.arguments || {});
      } catch (err) {
        parsedArgs = { _raw: tc.function?.arguments, _error: err?.message };
      }

      if (typeof onToolStart === 'function') {
        try {
          onToolStart(toolName, parsedArgs);
        } catch {
          // Ignore external telemetry errors
        }
      }

      if (typeof logger === 'function') {
        logger('tool_call_start', { tool: toolName, args: parsedArgs, step });
      }

      const result = await skillRegistry.execute(toolName, parsedArgs, context);
      toolCallsExecuted += 1;

      if (typeof onToolEnd === 'function') {
        try {
          onToolEnd(toolName, result);
        } catch {
          // Ignore external telemetry errors
        }
      }

      if (typeof logger === 'function') {
        logger('tool_call_end', { tool: toolName, ok: result?.ok, step });
      }

      const outputText = typeof result?.output === 'string'
        ? result.output
        : JSON.stringify(result?.output ?? '');

      currentMessages.push({
        role: 'tool',
        tool_call_id: tc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        content: outputText,
      });
    }

    if (step === safeMaxSteps) {
      let finalRes;
      try {
        finalRes = await chatCompletionFn({
          ...completionOptions,
          messages: currentMessages,
        });
      } catch (err) {
        // Some providers reject the whole generation if the model attempts
        // another tool call while no `tools` were offered (effectively
        // tool_choice: "none"). Retry once WITH tools exposed so the
        // provider accepts the turn; we still treat whatever text comes
        // back as final, since we're out of tool-call budget either way.
        logSkillRunnerEvent('final_step_no_tools_failed', {
          error: err?.message || String(err),
          step,
        }, logger);
        try {
          finalRes = await chatCompletionFn({
            ...completionOptions,
            messages: currentMessages,
            tools,
          });
        } catch (retryErr) {
          logSkillRunnerEvent('final_step_retry_failed', {
            error: retryErr?.message || String(retryErr),
            step,
          }, logger);
          return {
            text: 'I looked into that but hit an error putting together the final answer. Could you try asking again?',
            steps: step + 1,
            toolCallsExecuted,
            messages: currentMessages,
            error: retryErr?.message || String(retryErr),
          };
        }
      }
      const finalText = typeof finalRes === 'object' ? String(finalRes.text || '') : String(finalRes || '');
      return {
        text: finalText,
        steps: step + 1,
        toolCallsExecuted,
        messages: currentMessages,
      };
    }
  }

  return {
    text: '',
    steps: safeMaxSteps,
    toolCallsExecuted,
    messages: currentMessages,
  };
}

module.exports = {
  runSkillLoop,
  buildToolUsePolicy,
  DEFAULT_MAX_STEPS,
};
