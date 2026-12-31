import { invokeUnifiedCli } from '../cli/client.js';

const CATEGORY_LABELS = {
  auto: '自动识别',
  general: '通用任务',
  coding: '编程开发',
  writing: '文案写作',
  image: 'AI 绘图',
  analysis: '分析研究',
  roleplay: '角色/智能体设定'
};

export const DEPTH_PROFILES = {
  low: {
    id: 'low',
    label: '低（快速）',
    minSteps: 2,
    maxSteps: 3,
    roadmapInstruction: '规划 2 到 3 个最核心的决策维度（快速收敛，直击目标与输出形式，避免繁琐细节）。',
    stepInstruction: '问题保持简明直白，选项精炼高区分度，帮用户快速定调。'
  },
  medium: {
    id: 'medium',
    label: '中（均衡）',
    minSteps: 4,
    maxSteps: 5,
    roadmapInstruction: '规划 4 到 5 个关键提示词精化维度，兼顾目标方向、受众风格、核心要素与输出约束。',
    stepInstruction: '问题紧扣当前任务，兼顾易懂性与专业度。'
  },
  high: {
    id: 'high',
    label: '高（深度）',
    minSteps: 6,
    maxSteps: 7,
    roadmapInstruction: '规划 6 到 7 个深度精化维度，除基础方向外，必须深入覆盖边界约束、反面禁忌、质量评估标准与交互/结构细节。',
    stepInstruction: '问题深入具体，选项体现专业取舍与工程化/行业最佳实践。'
  },
  exhaustive: {
    id: 'exhaustive',
    label: '事无巨细（全维）',
    minSteps: 8,
    maxSteps: 10,
    roadmapInstruction: '规划 8 到 10 个极其全面、逐层递进的精化维度（例如：核心目标、目标受众与场景、角色/语气、技术或方法论框架、必备要素、边界与禁止事项、异常/兜底策略、输出结构与格式规范、示例风格、自检与质量标准），力求覆盖所有潜在歧义。',
    stepInstruction: '按「事无巨细」标准深入挖掘细节与隐含假设，选项清晰呈现不同深度方案的差异。'
  }
};

function getDepthProfile(depth) {
  return DEPTH_PROFILES[depth] || DEPTH_PROFILES.medium;
}

export const OPTION_TONE_PROFILES = {
  simple: {
    id: 'simple',
    label: '简单（通俗白话）',
    instruction:
      '选项下方的 description 必须使用完全通俗的生活化大白话来说明含义，避免生僻专业术语和英文缩写，让零基础外行也能一眼看懂；字数保持与普通档一致的简短长度（1句话），只改变通俗程度，不要缩短或拉长字数。'
  },
  normal: {
    id: 'normal',
    label: '普通（清晰平衡）',
    instruction:
      '选项下方的 description 使用清晰平实、兼顾易懂性与准确度的常规表达，可适度使用常见概念；保持 1 句话的简短长度。'
  },
  professional: {
    id: 'professional',
    label: '专业（行业术语）',
    instruction:
      '选项下方的 description 必须使用该领域标准、精准的专业术语与行业概念来界定差异，面向有经验的专业人士；字数保持与普通档一致的简短长度（1句话），只提升表述的专业程度，不要刻意堆砌或拉长字数。'
  }
};

function getOptionToneProfile(optionTone) {
  return OPTION_TONE_PROFILES[optionTone] || OPTION_TONE_PROFILES.normal;
}

export function extractJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('AI 未返回有效文本');
  }

  const trimmed = rawText.trim();

  // 1. Direct parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue
  }

  // 2. Markdown fenced code block
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // continue
    }
  }

  // 3. Outermost JSON object
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      // continue
    }
  }

  throw new Error(`AI 返回内容不是合法 JSON，请重试或更换模型。原始片段: ${trimmed.slice(0, 200)}`);
}

function formatAnswers(answers = []) {
  if (!Array.isArray(answers) || answers.length === 0) {
    return '（尚未进行选择）';
  }
  return answers
    .map((item, idx) => {
      if (item.skipped) {
        return `${idx + 1}. [${item.dimension}]：用户选择跳过`;
      }
      const chosen = [];
      if (Array.isArray(item.selected) && item.selected.length > 0) {
        chosen.push(item.selected.join('、'));
      }
      if (item.custom && item.custom.trim()) {
        chosen.push(`自定义补充：${item.custom.trim()}`);
      }
      return `${idx + 1}. [${item.dimension}]（问题：${item.question || ''}）=> ${chosen.join('；') || '无'}`;
    })
    .join('\n');
}

function normalizeStep(rawStep, fallbackDimension = '细节澄清') {
  const options = Array.isArray(rawStep?.options)
    ? rawStep.options
        .filter((o) => o && (o.label || typeof o === 'string'))
        .slice(0, 6)
        .map((o) =>
          typeof o === 'string'
            ? { label: o, description: '', tag: '' }
            : {
                label: String(o.label).trim(),
                description: String(o.description || '').trim(),
                tag: String(o.tag || '').trim()
              }
        )
    : [];

  if (options.length === 0) {
    throw new Error('AI 未能生成有效的引导选项，请重试');
  }

  return {
    dimension: String(rawStep.dimension || fallbackDimension).trim(),
    question: String(rawStep.question || `请选择「${fallbackDimension}」相关的偏好`).trim(),
    reason: String(rawStep.reason || '').trim(),
    allowMultiple: Boolean(rawStep.allowMultiple),
    options
  };
}

const CORE_SYSTEM_RULE = `你是一名顶级的「提示词工程引导专家」（Prompt Engineering Architect）。
你的核心职责不是直接替用户完成任务或生成成品，而是通过清晰、渐进式的多轮引导选择题，帮助用户把一个笼统或初步的想法，一步步精化为高质量、可直接复制给任意 AI 使用的专业提示词。

关键原则：
1. 绝对不要直接生成最终成品（例如不要直接写完整代码、完整文章），只做「需求澄清引导」或「最终提示词合成」。
2. 每个引导问题都要紧扣用户当前任务与之前的选择，选项必须具体、有区分度、有启发意义，拒绝空洞泛泛的模板选项。
3. 使用简体中文输出（除非用户明确要求其他语言）。
4. 严格按照要求的 JSON 结构输出，不要附加任何解释性文字。`;

export async function startSession({
  requirement,
  category = 'auto',
  depth = 'medium',
  optionTone = 'normal',
  providerId
}) {
  if (!requirement || !String(requirement).trim()) {
    throw new Error('请先输入你的需求描述');
  }

  const categoryHint = CATEGORY_LABELS[category] || category;
  const depthProfile = getDepthProfile(depth);
  const toneProfile = getOptionToneProfile(optionTone);
  const prompt = `用户的原始需求如下：
"""
${String(requirement).trim()}
"""
用户指定的任务类别：${categoryHint}
用户选择的思考强度：${depthProfile.label}（目标决策步数：${depthProfile.minSteps}~${depthProfile.maxSteps} 步）
用户选择的选项描述专业度：${toneProfile.label}

请你完成两件事：
1. 分析用户需求，严格按照思考强度要求：${depthProfile.roadmapInstruction}（按从核心方向到细节约束的顺序排列，roadmap 数组长度必须在 ${depthProfile.minSteps} 到 ${depthProfile.maxSteps} 之间）。
2. 立即生成第 1 个维度的引导选择题（step），提供 4~5 个高质量、具体的选项卡片，帮助用户轻松点击选择。${depthProfile.stepInstruction}
3. 选项描述专业度要求：${toneProfile.instruction}

请严格返回如下 JSON 格式：
{
  "category": "coding | writing | image | analysis | roleplay | general",
  "understanding": "用1-2句话准确概括你对用户需求的理解",
  "roadmap": [
    { "id": "dim_1", "title": "维度简短标题（2-6字）", "goal": "这一步要明确什么" }
  ],
  "step": {
    "dimension": "与 roadmap[0].title 一致",
    "question": "清晰友好的引导问题",
    "reason": "一句话说明为什么这个选择会影响最终提示词效果",
    "allowMultiple": false,
    "options": [
      {
        "label": "选项名称（简短明确）",
        "description": "按上述「选项描述专业度」要求撰写的一句话说明（控制同样简短字数，只体现对应专业程度）",
        "tag": "可选短标签，如 推荐 / 新手友好 / 进阶 / 极简"
      }
    ]
  }
}`;

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: CORE_SYSTEM_RULE,
    prompt,
    temperature: 0.65,
    expectJson: true
  });

  const parsed = extractJson(cliRes.content);
  const roadmap = Array.isArray(parsed.roadmap) && parsed.roadmap.length > 0
    ? parsed.roadmap.slice(0, depthProfile.maxSteps).map((item, idx) => ({
        id: String(item.id || `dim_${idx + 1}`),
        title: String(item.title || `步骤 ${idx + 1}`).trim(),
        goal: String(item.goal || '').trim()
      }))
    : [
        { id: 'dim_1', title: '目标与场景', goal: '明确使用场景和核心目标' },
        { id: 'dim_2', title: '风格与受众', goal: '明确表达风格和面向人群' },
        { id: 'dim_3', title: '核心要点', goal: '明确必须包含的内容要素' },
        { id: 'dim_4', title: '输出与约束', goal: '明确格式要求和限制条件' }
      ].slice(0, depthProfile.maxSteps);

  const step = normalizeStep(parsed.step, roadmap[0].title);

  return {
    category: parsed.category || (category === 'auto' ? 'general' : category),
    depth: depthProfile.id,
    optionTone: toneProfile.id,
    understanding: String(parsed.understanding || '已理解你的需求，我们将通过几个步骤把它精化为高质量提示词。').trim(),
    roadmap,
    step,
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}

export async function nextStep({
  requirement,
  category = 'general',
  depth = 'medium',
  optionTone = 'normal',
  understanding = '',
  roadmap = [],
  answers = [],
  extraDeepDive = false,
  providerId
}) {
  const answeredCount = Array.isArray(answers) ? answers.length : 0;
  const depthProfile = getDepthProfile(depth);
  const toneProfile = getOptionToneProfile(optionTone);

  if (!extraDeepDive && Array.isArray(roadmap) && answeredCount >= roadmap.length) {
    return {
      readyToSynthesize: true,
      step: null
    };
  }

  const nextTarget =
    !extraDeepDive && Array.isArray(roadmap) && roadmap[answeredCount]
      ? roadmap[answeredCount]
      : null;

  const targetInstruction = extraDeepDive
    ? '用户希望在现有选择基础上「再深入精化一步」。请找出一个尚未覆盖、但能显著提升最终提示词质量的高价值维度（如边界条件、反面约束、示例结构、评分标准或交付细节），并给出 4~5 个具体选项。'
    : `接下来要引导的规划维度是：${nextTarget ? `「${nextTarget.title}」（目标：${nextTarget.goal}）` : '下一个最关键的未明确维度'}。请紧密结合用户之前的所有选择来定制问题和选项，确保选项与前文高度连贯，不要重复问已经明确的信息。思考强度要求：${depthProfile.stepInstruction}`;

  const prompt = `用户原始需求：
"""
${String(requirement || '').trim()}
"""
任务类别：${CATEGORY_LABELS[category] || category}
任务理解：${understanding}
规划路径：${roadmap.map((r, i) => `${i + 1}.${r.title}`).join(' -> ')}
选项描述专业度：${toneProfile.label}（${toneProfile.instruction}）

用户已完成的选择：
${formatAnswers(answers)}

${targetInstruction}

请严格返回如下 JSON 格式：
{
  "readyToSynthesize": false,
  "step": {
    "dimension": "当前维度标题（2-6字）",
    "question": "结合前文定制的引导问题",
    "reason": "一句话说明这一步如何提升最终提示词质量",
    "allowMultiple": true,
    "options": [
      {
        "label": "选项名称",
        "description": "按上述「选项描述专业度」要求撰写的一句话说明（控制同样简短字数，只体现对应专业程度）",
        "tag": "可选短标签，如 推荐 / 常用 / 进阶"
      }
    ]
  }
}`;

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: CORE_SYSTEM_RULE,
    prompt,
    temperature: 0.65,
    expectJson: true
  });

  const parsed = extractJson(cliRes.content);
  if (!extraDeepDive && parsed.readyToSynthesize && !parsed.step) {
    return {
      readyToSynthesize: true,
      step: null,
      meta: {
        providerId: cliRes.providerId,
        providerName: cliRes.providerName,
        model: cliRes.model,
        durationMs: cliRes.durationMs
      }
    };
  }

  const step = normalizeStep(parsed.step, nextTarget?.title || '深入精化');
  return {
    readyToSynthesize: false,
    step,
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}

function formatConflictResolutions(resolutions = []) {
  if (!Array.isArray(resolutions) || resolutions.length === 0) {
    return '';
  }
  const lines = resolutions
    .filter((r) => r && (r.chosen || (r.custom && r.custom.trim())))
    .map((r, idx) => {
      const decision = [r.chosen, r.custom?.trim() ? `补充：${r.custom.trim()}` : '']
        .filter(Boolean)
        .join('；');
      const pair = Array.isArray(r.between) && r.between.length > 0 ? `（涉及：${r.between.join(' vs ')}）` : '';
      return `${idx + 1}. [${r.title || '冲突项'}]${pair} => 最终裁决：${decision}`;
    });
  return lines.join('\n');
}

export async function diagnoseConflicts({
  requirement,
  category = 'general',
  optionTone = 'normal',
  understanding = '',
  answers = [],
  providerId
}) {
  const toneProfile = getOptionToneProfile(optionTone);
  const prompt = `请你作为资深提示词架构师，在正式合成最终提示词之前，对用户的原始需求与所有引导选择进行一次严格的「冲突与张力诊断」。

用户原始需求：
"""
${String(requirement || '').trim()}
"""
任务类别：${CATEGORY_LABELS[category] || category}
任务理解：${understanding}
选项描述专业度：${toneProfile.label}（${toneProfile.instruction}）

用户已完成的选择：
${formatAnswers(answers)}

诊断要求：
1. 仔细比对「原始需求」与「各轮选择」以及「不同轮次选择之间」，检查是否存在：
   - 直接矛盾或互斥约束（例如：既要求单文件零依赖，又要求后端数据库与多人实时同步；既要求300字极简，又要求深度长文与完整案例）；
   - 风格/受众/技术栈/输出格式上的严重张力，若不先明确优先级，会让下游 AI 无所适从或顾此失彼。
2. 严禁为了凑数而强行制造假冲突！如果所有需求逻辑自洽、没有实质性冲突，请诚实返回 "hasConflicts": false 和空数组 "conflicts": []。
3. 若确实存在冲突，最多提炼 1~4 个最核心的冲突项，为每个冲突提供 2~3 个清晰、可落地的裁决方案（如「优先A」、「优先B」、「折中分层方案」），裁决方案的 description 同样遵守上述「选项描述专业度」要求。

请严格返回如下 JSON 格式：
{
  "hasConflicts": true,
  "summary": "用1句话概括诊断结论（例如：检测到 2 处需求张力，建议先明确取舍；或：各项需求高度一致，未发现明显冲突）",
  "conflicts": [
    {
      "id": "conflict_1",
      "title": "冲突简短标题（6-16字）",
      "severity": "high | medium",
      "between": ["冲突来源A（如：原始需求：...）", "冲突来源B（如：第2步：...）"],
      "explanation": "用1句话说明为什么这两项放在一起会影响最终提示词效果",
      "resolutions": [
        {
          "label": "裁决方案名称",
          "description": "选择此方案后最终提示词将如何取舍",
          "tag": "推荐 | 保守 | 折中"
        }
      ]
    }
  ]
}`;

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: CORE_SYSTEM_RULE,
    prompt,
    temperature: 0.35,
    expectJson: true
  });

  const parsed = extractJson(cliRes.content);
  const rawList = Array.isArray(parsed.conflicts) ? parsed.conflicts : [];
  const conflicts = rawList
    .filter((c) => c && c.title && Array.isArray(c.resolutions) && c.resolutions.length > 0)
    .slice(0, 4)
    .map((c, idx) => ({
      id: String(c.id || `conflict_${idx + 1}`),
      title: String(c.title).trim(),
      severity: c.severity === 'high' ? 'high' : 'medium',
      between: Array.isArray(c.between) ? c.between.map((b) => String(b).trim()).filter(Boolean) : [],
      explanation: String(c.explanation || '').trim(),
      resolutions: c.resolutions
        .filter((r) => r && (r.label || typeof r === 'string'))
        .slice(0, 4)
        .map((r) =>
          typeof r === 'string'
            ? { label: r, description: '', tag: '' }
            : {
                label: String(r.label).trim(),
                description: String(r.description || '').trim(),
                tag: String(r.tag || '').trim()
              }
        )
    }));

  const hasConflicts = conflicts.length > 0;
  return {
    hasConflicts,
    summary: String(
      parsed.summary ||
        (hasConflicts
          ? `检测到 ${conflicts.length} 处潜在需求冲突，建议先确认取舍再合成最终提示词。`
          : '需求一致性检查通过，未发现明显冲突，可直接生成最终提示词。')
    ).trim(),
    conflicts,
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}

const STYLE_INSTRUCTIONS = {
  structured: '生成「结构化完整版」提示词：使用清晰的 Markdown 分节（如 角色设定、任务背景、核心要求、约束条件、输出格式、工作流程），逻辑严密、即拿即用。',
  xml: '生成「XML 标签结构版」提示词（借鉴 Anthropic / 现代推理模型最佳实践）：使用语义化 XML 标签如 <role>、<context>、<task>、<requirements>、<constraints>、<output_format> 清晰分隔各模块，便于大模型精准遵循边界。',
  concise: '生成「精简高密度版」提示词：去掉冗余修饰，用紧凑、精准、指令感强的段落表达所有关键约束，适合快速粘贴对话。',
  system: '生成「可复用 System Prompt 模板」：面向智能体或重复使用场景，使用清晰的规则条款，并在需要用户后续填入具体内容的位置使用 {{变量名}} 占位符。'
};

export async function synthesizePrompt({
  requirement,
  category = 'general',
  understanding = '',
  answers = [],
  conflictResolutions = [],
  style = 'structured',
  targetLanguage = 'zh',
  providerId
}) {
  const styleDesc = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.structured;
  const langDesc =
    targetLanguage === 'en'
      ? '最终生成的 prompt 字段请使用地道、专业的英文编写（title、summary、highlights、usageTips 仍使用中文说明）。'
      : '最终生成的 prompt 字段请使用清晰、专业的简体中文编写。';
  const resolutionBlock = formatConflictResolutions(conflictResolutions);

  const prompt = `现在请根据用户的原始需求和每一轮的引导选择，为用户合成「最终提示词」。
切记：你输出的是「交给 AI 执行的提示词本身」，绝不是直接完成该任务后的成品！

用户原始需求：
"""
${String(requirement || '').trim()}
"""
任务类别：${CATEGORY_LABELS[category] || category}
任务理解：${understanding}

用户逐步做出的选择：
${formatAnswers(answers)}
${resolutionBlock ? `\n用户已确认的冲突裁决（最高优先级，若与上方零散选择存在张力，必须严格以以下裁决为准）：\n${resolutionBlock}\n` : ''}
格式要求：
- ${styleDesc}
- ${langDesc}
- 将用户的每一项有效选择自然、准确地融入提示词中，不遗漏关键细节，也不编造与用户选择冲突的要求。

请严格返回如下 JSON 格式：
{
  "title": "为这条提示词起一个简洁标题（8-18字）",
  "prompt": "完整的最终提示词正文（可直接复制使用，支持换行和 Markdown）",
  "summary": "一句话总结这条提示词的核心优势",
  "highlights": ["融入的关键要点1", "融入的关键要点2", "融入的关键要点3"],
  "usageTips": ["给用户的使用建议1（例如适合搭配什么输入或如何继续追问）", "使用建议2"]
}`;

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: CORE_SYSTEM_RULE,
    prompt,
    temperature: 0.55,
    expectJson: true
  });

  const parsed = extractJson(cliRes.content);
  if (!parsed.prompt || !String(parsed.prompt).trim()) {
    throw new Error('AI 未返回最终提示词正文，请重试');
  }

  return {
    title: String(parsed.title || '精化后的提示词').trim(),
    prompt: String(parsed.prompt).trim(),
    summary: String(parsed.summary || '').trim(),
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String) : [],
    usageTips: Array.isArray(parsed.usageTips) ? parsed.usageTips.map(String) : [],
    style,
    targetLanguage,
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}

export async function explainOption({
  requirement = '',
  understanding = '',
  dimension = '',
  question = '',
  option = {},
  siblingOptions = [],
  answers = [],
  messages = [],
  providerId
}) {
  if (!option || !option.label) {
    throw new Error('缺少需要解释的选项信息');
  }

  const siblingNames = Array.isArray(siblingOptions) && siblingOptions.length > 0
    ? siblingOptions
        .filter((o) => o && o.label && o.label !== option.label)
        .map((o) => o.label)
        .join('、')
    : '无';

  const explainSystem = `你是「提示词决策顾问」（极速直答模式）。
严格规则：
1. **快速直答、低思考开销**：不要调用任何外部工具、不要长篇铺垫、不要反问，直接用通俗中文在 120~200 字内讲清楚核心意思（追问时也可控制在 250 字内，除非用户要求展开）。
2. 用简洁清晰的 Markdown 要点（粗体关键词 + 短列表）输出，便于快速扫读。
3. 只解释该选项的含义与取舍，不要直接生成最终成品。

上下文：
- 需求：${String(requirement || '').trim().slice(0, 260)}
- 当前维度：${dimension || '决策选项'}（同组其他选项：${siblingNames}）
- 咨询选项：**${option.label}**${option.description ? `（${option.description}）` : ''}`;

  const initialQuestion = `请用 3 条简短要点快速解释「${option.label}」：① 是什么意思；② 选它对最终提示词有什么影响；③ 适合什么情况选。`;
  let conversation = Array.isArray(messages) && messages.length > 0
    ? messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
        .map((m) => ({ role: m.role, content: String(m.content) }))
    : [{ role: 'user', content: initialQuestion }];

  // Gemini and strict chat APIs require the conversation history to start with a user turn
  if (conversation.length > 0 && conversation[0].role !== 'user') {
    conversation = [{ role: 'user', content: initialQuestion }, ...conversation];
  }

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: explainSystem,
    messages: conversation,
    temperature: 0.4,
    maxTokens: 480,
    fast: true,
    expectJson: false
  });

  return {
    reply: cliRes.content,
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}

export async function refinePrompt({
  currentPrompt,
  instruction,
  requirement = '',
  answers = [],
  providerId
}) {
  if (!currentPrompt || !instruction) {
    throw new Error('缺少当前提示词或微调指令');
  }

  const prompt = `请根据用户的微调要求，改写下面这条提示词。
切记：输出结果仍然是「提示词本身」，不要直接执行该提示词。

原始需求参考：${requirement}
历史选择参考：
${formatAnswers(answers)}

当前提示词：
"""
${currentPrompt}
"""

用户的微调要求：
"""
${instruction}
"""

请严格返回如下 JSON 格式：
{
  "prompt": "微调后的完整提示词正文",
  "changeNote": "一句话说明本次微调做了哪些改进"
}`;

  const cliRes = await invokeUnifiedCli({
    providerId,
    system: CORE_SYSTEM_RULE,
    prompt,
    temperature: 0.5,
    expectJson: true
  });

  const parsed = extractJson(cliRes.content);
  if (!parsed.prompt || !String(parsed.prompt).trim()) {
    throw new Error('AI 未返回微调后的提示词，请重试');
  }

  return {
    prompt: String(parsed.prompt).trim(),
    changeNote: String(parsed.changeNote || '已按要求完成微调').trim(),
    meta: {
      providerId: cliRes.providerId,
      providerName: cliRes.providerName,
      model: cliRes.model,
      durationMs: cliRes.durationMs
    }
  };
}
