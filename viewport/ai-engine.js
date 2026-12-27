/**
 * Sporos Germinator AI Teacher's Assistant Engine (v0.7.0)
 *
 * Pluggable, zero-lock-in AI backend supporting:
 *   1. Local School AI Hub / Ollama / LM Studio / vLLM (OpenAI-compatible /v1/chat/completions)
 *   2. BYOK OpenAI-compatible API endpoint (session-only key)
 *   3. Zero-Setup Offline Guided Coach (works 100% offline on GitHub Pages with rich blueprints
 *      and adaptive scaffolding — ideal for instant trial without configuring a server!)
 *
 * Core rule: AI drafts heavy research, real-world connections, outer-orbit factoids,
 * teacher comprehension checks, and gap critiques — humans ALWAYS curate, verify, and seal.
 * License: AGPL-3.0
 */

const AI_CONFIG_STORAGE = 'sporos.germinator.aiConfig.v1';

export const DEFAULT_AI_CONFIG = {
  mode: 'offline-coach', // 'offline-coach' | 'local-hub' | 'byok'
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5:14b',
  apiKey: '',
};

export function loadAiConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(AI_CONFIG_STORAGE) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        mode: raw.mode || 'offline-coach',
        baseUrl: raw.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
        model: raw.model || DEFAULT_AI_CONFIG.model,
        apiKey: '', // Never persist secret API keys to localStorage by default
      };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_AI_CONFIG };
}

export function saveAiConfig(cfg) {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify({
      mode: cfg.mode,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
    }));
  } catch { /* ignore */ }
}

export function getAiModelLabel(cfg) {
  if (cfg.mode === 'local-hub') return `local-hub:${cfg.model || 'llm'}`;
  if (cfg.mode === 'byok') return `byok:${cfg.model || 'llm'}`;
  return 'sporos-germinator:offline-coach';
}

export async function testAiConnection(cfg) {
  if (cfg.mode === 'offline-coach') {
    return { ok: true, message: 'Offline Guided Coach active — works 100% offline with zero server setup.' };
  }
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  if (!base) return { ok: false, message: 'Enter a base URL (e.g. http://localhost:11434/v1).' };

  const headers = { Accept: 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  try {
    const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { ok: false, message: `Server responded HTTP ${res.status}. Check endpoint & CORS settings.` };
    const data = await res.json();
    const models = (data.data || []).map((m) => m.id).filter(Boolean);
    return {
      ok: true,
      models,
      message: models.length > 0
        ? `Connected! Found ${models.length} model(s) (e.g. ${models.slice(0, 3).join(', ')}).`
        : 'Connected to OpenAI-compatible AI endpoint!',
    };
  } catch (err) {
    return {
      ok: false,
      message: `Could not reach ${base} (${err.message}). Tip: for Ollama on localhost, set OLLAMA_ORIGINS="*" or switch to Offline Guided Coach.`,
    };
  }
}

async function callOpenAiJson(cfg, systemPrompt, userPrompt) {
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model || 'qwen2.5:14b',
      temperature: 0.45,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw new Error(`AI endpoint HTTP ${res.status}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '';
  const match = content.match(/```json\s*([\s\S]*?)```/i) || content.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (!match) throw new Error('Model response did not contain valid JSON.');
  return JSON.parse(match[1]);
}

// ============================================================================
// Rich Zero-Setup Curriculum Blueprints (Instant Teacher Experience!)
// ============================================================================
export const STARTER_BLUEPRINTS = [
  {
    id: 'ohms-law-circuits',
    label: 'Electricity, Circuits & Ohm\'s Law',
    subject: 'Physics & Trades',
    gradeLevel: 'Grade 9–10 / Tech Shop',
    thesis: 'Turn V = I × R from an abstract triangle into hands-on mastery: safely wiring LEDs, diagnosing blown fuses, and sizing solar battery circuits.',
    learningObjectives: [
      'Explain voltage, current, and resistance using a physical water-pressure analogy.',
      'Calculate safe resistor values to protect LEDs and components using V = I × R.',
      'Predict how series vs. parallel wiring changes brightness, current draw, and breaker trips.',
    ],
    spores: [
      {
        id: 'sp-seed',
        title: 'Why Do Breakers Trip? (The Circuit Seed)',
        role: 'seed',
        cluster: 'seed',
        weight: 1.0,
        trailOrder: 1,
        layer: 'human',
        summary: 'Start with a relatable kitchen mystery: why running the toaster and microwave together flips the wall breaker.',
        body: 'Plug in a toaster AND a microwave on the same kitchen outlet and *CLICK*—the room goes dark. Nothing is broken; a tiny safety switch just stopped the copper wire inside your wall from overheating.\n\nIn this unit, we unpack **voltage**, **current**, and **resistance** so you can predict—and safely design—real electrical circuits.',
        realWorldHook: 'Every home breaker panel, car fuse box, and phone charger runs on this exact relationship between current and heat.',
        rationale: 'Anchors the entire electricity unit in an everyday household moment every student has experienced before introducing a single formula.',
        relations: [],
      },
      {
        id: 'sp-ohm',
        title: 'Voltage, Current & Resistance (Ohm\'s Law)',
        role: 'source',
        cluster: 'concepts',
        weight: 0.92,
        trailOrder: 2,
        layer: 'probabilistic',
        summary: 'Voltage pushes electrons (V), resistance narrows the pipe (Ω), and current is the actual flow rate (A): V = I × R.',
        body: 'Think of electricity moving through copper like water moving through a garden hose:\n\n- **Voltage (`V`, Volts):** The water pressure pushing charge forward.\n- **Current (`I`, Amps):** How much charge flows past a point every second.\n- **Resistance (`R`, Ohms `Ω`):** How narrow or rough the pipe is.\n\n**Ohm\'s Law:** `V = I × R` (or `I = V / R`). Halve the resistance while keeping voltage fixed, and the current **doubles**.',
        realWorldHook: 'A dead AA battery still measures ~1.1V unloaded, but its internal resistance spikes so it cannot push enough current to spin a motor.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'If a student wires a 9V battery across a 10Ω resistor instead of a 1000Ω resistor, what happens to the current and why does it matter for shop safety?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-seed', type: 'buildsOn' }],
      },
      {
        id: 'sp-series-parallel',
        title: 'Series vs. Parallel Wiring',
        role: 'source',
        cluster: 'concepts',
        weight: 0.86,
        trailOrder: 3,
        layer: 'probabilistic',
        summary: 'Series loops share one current path (old holiday lights); parallel branches share full voltage (your house outlets).',
        body: 'There are two fundamental ways to connect multiple loads:\n\n1. **Series:** One single loop. Every component shares the exact same current, and voltage splits among them. If one bulb burns out, the whole loop opens.\n2. **Parallel:** Independent rungs on a ladder. Every outlet receives full wall voltage (`120V`), and total current equals the **sum** of every branch.',
        realWorldHook: 'Your kitchen outlets are wired in parallel—so plugging in both a 10A toaster and an 8A microwave pulls 18A through the same 15A breaker!',
        rationale: '',
        comprehensionCheck: {
          prompt: 'Why does adding another appliance to a parallel household circuit INCREASE total current drawn from the breaker, even though each appliance has positive resistance?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-ohm', type: 'buildsOn' }],
      },
      {
        id: 'sp-led-lab',
        title: 'Hands-On Lab: Sizing an LED Resistor',
        role: 'brief',
        cluster: 'applied',
        weight: 0.9,
        trailOrder: 4,
        layer: 'probabilistic',
        summary: 'Apply R = (V_supply − V_led) / I_led to light a red LED on a 9V battery without popping it.',
        body: 'A standard red LED drops about `2.0V` and likes `20 mA` (`0.020 A`) of current. Connect it straight to a `9V` battery and it flashes bright—then burns out permanently!\n\nTo protect it, put a resistor in series:\n\n- Remaining voltage across resistor: `9V - 2V = 7V`\n- Required resistance: `R = 7V / 0.020A = 350 Ω` (use the nearest common **`330 Ω`** or **`470 Ω`** resistor!)',
        realWorldHook: 'This exact calculation is the first step in building Arduino projects, bike taillights, and custom dashboard indicators.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'Why is picking a 470Ω resistor safer than a 220Ω resistor when our calculated target is 350Ω?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [
          { target: 'sp-ohm', type: 'appliesInRealWorld', transmutation: 'Abstract V = I × R → choosing a real 470Ω resistor so a 9V battery lights an LED safely.' },
          { target: 'sp-series-parallel', type: 'appliesInRealWorld' },
        ],
      },
    ],
    factoids: [
      {
        id: 'fac-eel',
        title: 'Electric Eels Wire 6,000 Cells in Series',
        domain: 'Marine Biology',
        fact: 'An electric eel generates up to 600 volts not from one giant organ, but by stacking ~6,000 tiny 0.1V electrocyte cells in series—just like AA batteries inside a flashlight!',
        bridgeNote: 'Nature invented series battery packs millions of years before Alessandro Volta.',
        targetSpore: 'sp-series-parallel',
        eccentricity: 0.62,
      },
      {
        id: 'fac-copper-drift',
        title: 'Electrons Crawl Slower Than a Snail',
        domain: 'Condensed Matter Physics',
        fact: 'While electrical signals race down a wire near light speed, individual electrons drift at less than 1 millimeter per second—like pushing one end of a pipe already full of marbles.',
        bridgeNote: 'Explains why your bedroom light turns on instantly even though electrons barely move!',
        targetSpore: 'sp-ohm',
        eccentricity: 0.68,
      },
    ],
    gaps: [
      {
        id: 'gap-safety-lab',
        category: 'safety',
        severity: 'critical',
        description: 'Unit introduces household 120V breakers alongside 9V benchtop labs—add a clear safety boundary warning students never to probe wall mains.',
        status: 'open',
        resolutionNote: '',
      },
      {
        id: 'gap-power-wattage',
        category: 'completeness',
        severity: 'recommended',
        description: 'Consider adding a short note on Electrical Power (P = V × I in Watts) so students can read appliance labels directly.',
        status: 'open',
        resolutionNote: '',
      },
    ],
  },

  {
    id: 'photosynthesis-solar',
    label: 'Photosynthesis & Living Solar Panels',
    subject: 'Biology & Ecology',
    gradeLevel: 'Grade 7–8 Life Science',
    thesis: 'Discover how leaves turn sunlight, air, and water into the food and oxygen powering nearly every ecosystem on Earth.',
    learningObjectives: [
      'Trace the inputs (sunlight, CO₂, H₂O) and outputs (glucose, O₂) of photosynthesis.',
      'Explain why most leaves look green by connecting chlorophyll pigments to light wavelengths.',
      'Connect plant biomass directly back to carbon captured from thin air—not soil!',
    ],
    spores: [
      {
        id: 'sp-seed',
        title: 'Where Does a Giant Redwood Tree Come From?',
        role: 'seed',
        cluster: 'seed',
        weight: 1.0,
        trailOrder: 1,
        layer: 'human',
        summary: 'Surprise: 95% of a massive tree\'s dry weight does NOT come from the soil—it is built out of invisible CO₂ gas from the air!',
        body: 'In 1648, Jan van Helmont grew a willow tree in a weighed pot of soil for five years. The tree gained **164 pounds**, yet the soil lost barely **two ounces**!\n\nWhere did the wood come from? **Thin air and water**, stitched together by sunlight inside microscopic leaf factories.',
        realWorldHook: 'Every wooden desk, cotton shirt, and apple in your lunchbox is solidified sunlight and atmospheric carbon.',
        rationale: 'Breaks the #1 student misconception ("plants eat dirt") in the first two minutes of class with a memorable historical experiment.',
        relations: [],
      },
      {
        id: 'sp-chloroplast',
        title: 'Chloroplasts & Why Leaves Are Green',
        role: 'source',
        cluster: 'concepts',
        weight: 0.9,
        trailOrder: 2,
        layer: 'probabilistic',
        summary: 'Chlorophyll absorbs red and blue light to energize electrons—and reflects the green light straight back to our eyes.',
        body: 'Inside plant cells sit tiny solar panels called **chloroplasts**, packed with green pigment molecules called **chlorophyll**.\n\n- Chlorophyll greedily absorbs **red** and **blue** wavelengths of sunlight.\n- It reflects **green** light—which is why healthy forests look green to us!\n- That captured energy splits water (`H₂O`), releasing breathable **`O₂`** gas.',
        realWorldHook: 'Indoor vertical farms glow bright magenta/purple because red + blue LEDs feed plants while skipping the green wavelengths leaves bounce away.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'If you tried to grow a houseplant under a pure green LED bulb, what would happen and why?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-seed', type: 'buildsOn' }],
      },
      {
        id: 'sp-calvin',
        title: 'Building Sugar from Thin Air (Glucose)',
        role: 'source',
        cluster: 'concepts',
        weight: 0.85,
        trailOrder: 3,
        layer: 'probabilistic',
        summary: 'Plants combine CO₂ from microscopic leaf pores (stomata) with hydrogen from water to build energy-rich glucose (C₆H₁₂O₆).',
        body: 'With sunlight energy stored in cellular batteries (`ATP` & `NADPH`), leaves pull **`CO₂`** through microscopic underside pores called **stomata**.\n\n**The Balanced Recipe:**\n`6 CO₂ + 6 H₂O + Sunlight → C₆H₁₂O₆ (Glucose) + 6 O₂`\n\nPlants then link glucose rings into **cellulose** (wood stems) and **starch** (potatoes & seeds).',
        realWorldHook: 'Bread, pasta, and maple syrup are all stored forms of sunlight captured by this exact chemical equation.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'In plain words for an 8th grader, what role does water (H₂O) play vs. carbon dioxide (CO₂) in building a glucose molecule?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-chloroplast', type: 'buildsOn' }],
      },
      {
        id: 'sp-leaf-lab',
        title: 'Kitchen Lab: Floating Spinach Leaf Disks',
        role: 'brief',
        cluster: 'applied',
        weight: 0.88,
        trailOrder: 4,
        layer: 'probabilistic',
        summary: 'Watch tiny submerged spinach leaf disks float back to the surface as photosynthesis fills them with real oxygen bubbles!',
        body: 'Punch 10 tiny disks from fresh spinach leaves, sink them in baking-soda water (a source of dissolved `CO₂`), and shine a bright lamp overhead.\n\nWithin 5–12 minutes, **tiny oxygen bubbles** form inside the leaf tissue—making the disks buoyant so they visibly rise to the top like miniature submarines!',
        realWorldHook: 'Changing lamp distance lets students measure how light intensity directly speeds up or slows down oxygen production.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'Why do we add a pinch of baking soda to the water in the floating spinach disk experiment?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [
          { target: 'sp-calvin', type: 'appliesInRealWorld', transmutation: 'Balanced 6CO₂ + 6H₂O equation → watching real oxygen bubbles lift submerged spinach disks under a lamp.' },
        ],
      },
    ],
    factoids: [
      {
        id: 'fac-sea-slug',
        title: 'The Solar-Powered Emerald Sea Slug',
        domain: 'Marine Zoology',
        fact: 'Elysia chlorotica—a bright green sea slug—steals living chloroplasts from the algae it eats and runs photosynthesis inside its own skin for months without eating again!',
        bridgeNote: 'Blurs the classic textbook line between animals and plants.',
        targetSpore: 'sp-chloroplast',
        eccentricity: 0.64,
      },
      {
        id: 'fac-ocean-o2',
        title: 'Half Your Breaths Come From Ocean Microbes',
        domain: 'Oceanography',
        fact: 'Rainforests get the fame, but microscopic marine phytoplankton produce roughly 50% of all oxygen on Earth—meaning every second breath you take came from the sea.',
        bridgeNote: 'Connects leaf-level chloroplasts to global ocean health and climate.',
        targetSpore: 'sp-seed',
        eccentricity: 0.58,
      },
    ],
    gaps: [
      {
        id: 'gap-respiration-link',
        category: 'misconception',
        severity: 'critical',
        description: 'Students often think plants only photosynthesize and never respire—clarify how plants use cellular respiration at night too.',
        status: 'open',
        resolutionNote: '',
      },
    ],
  },

  {
    id: 'fractions-kitchen-woodshop',
    label: 'Fractions in the Kitchen & Woodshop',
    subject: 'Applied Mathematics',
    gradeLevel: 'Grade 5–6 Math',
    thesis: 'Make fractions, scaling, and common denominators feel effortless by cooking scaled recipes and reading a real carpenter\'s tape measure.',
    learningObjectives: [
      'Scale recipe ingredients up and down by multiplying and dividing fractions.',
      'Add and subtract mixed numbers with unlike denominators (halves, quarters, eighths, sixteenths).',
      'Read and compare fractional inch marks accurately on a physical tape measure.',
    ],
    spores: [
      {
        id: 'sp-seed',
        title: 'Why Bakers & Carpenters Love Fractions',
        role: 'seed',
        cluster: 'seed',
        weight: 1.0,
        trailOrder: 1,
        layer: 'human',
        summary: 'Decimals like 0.3333… go on forever, while 1/3 cup and 3/8 inch give exact, physical cuts you can hold in your hand.',
        body: 'Try measuring `0.333333...` cups of flour! Fractions survive in kitchens, woodshops, and music studios because **halving, thirding, and quartering** are fast, exact physical actions.\n\nIn this unit, we master fractions where they actually live: scaling recipes and measuring real boards.',
        realWorldHook: 'Every measuring cup, socket wrench set, musical beat, and tape measure is a physical fraction ruler.',
        rationale: 'Gives 5th and 6th graders an immediate, tangible reason why fractions exist alongside decimals before practicing arithmetic.',
        relations: [],
      },
      {
        id: 'sp-equiv',
        title: 'Equivalent Fractions on a Tape Measure',
        role: 'source',
        cluster: 'concepts',
        weight: 0.9,
        trailOrder: 2,
        layer: 'probabilistic',
        summary: '1/2 = 2/4 = 4/8 = 8/16—the taller the tick mark on a tape measure, the simpler the fraction.',
        body: 'Look closely between `0` and `1` inch on a standard tape measure. Every time you split a segment in half, the denominator **doubles**:\n\n- Longest middle tick: **`1/2`**\n- Next tallest ticks: **`1/4`** and **`3/4`**\n- Medium ticks: **`1/8, 3/8, 5/8, 7/8`**\n- Shortest ticks: **sixteenths** (`1/16` to `15/16`)',
        realWorldHook: 'Knowing instantly that 6/8" equals 3/4" stops expensive cutting mistakes in woodworking and 3D printing.',
        rationale: '',
        comprehensionCheck: {
          prompt: 'How would you help a student who insists 3/8 inch is bigger than 1/2 inch because 3 and 8 are bigger numbers than 1 and 2?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-seed', type: 'buildsOn' }],
      },
      {
        id: 'sp-recipe-scale',
        title: 'Doubling & Halving a Pancake Recipe',
        role: 'brief',
        cluster: 'applied',
        weight: 0.88,
        trailOrder: 3,
        layer: 'probabilistic',
        summary: 'Multiplying a fraction by 1/2 simply doubles the denominator—turning 3/4 cup into 3/8 cup cleanly!',
        body: 'Your pancake recipe feeds 6 people and calls for **`3/4` cup of milk** and **`1 1/2` cups of flour**, but only 3 people are hungry!\n\n- Half of `3/4` cup = `(3/4) × (1/2) = 3/8` cup (one `1/4` cup + one `1/8` cup!).\n- Half of `1 1/2` cups = half of `3/2` = **`3/4` cup** of flour.',
        realWorldHook: 'Scaling recipes teaches fraction multiplication with a delicious reward when you get the math right!',
        rationale: '',
        comprehensionCheck: {
          prompt: 'A student only has a 1/4-cup scoop and needs 3/8 cup of milk. How can they visualize and measure it?',
          humanResponse: '',
          status: 'pending',
        },
        relations: [
          { target: 'sp-equiv', type: 'appliesInRealWorld', transmutation: 'Equivalent fractions → halving a 3/4-cup pancake recipe into 1/4 + 1/8 cup with real scoops.' },
        ],
      },
    ],
    factoids: [
      {
        id: 'fac-music-rhythm',
        title: 'Drum Beats Are Pure Fractions in Time',
        domain: 'Music Theory',
        fact: 'A classic 4/4 rock measure is literally four 1/4 notes adding up to 1 whole bar—split into 1/8 hi-hats and 1/16 snare fills, matching a carpenter\'s tape measure!',
        bridgeNote: 'Connects rhythm, DAWs, and drumming directly to binary fraction subdivisions.',
        targetSpore: 'sp-equiv',
        eccentricity: 0.6,
      },
    ],
    gaps: [
      {
        id: 'gap-unlike-denom',
        category: 'progression',
        severity: 'critical',
        description: 'Add a short practice bridge for thirds + halves (like 1/3 cup + 1/2 cup = 5/6 cup) since tape measures only show powers of two.',
        status: 'open',
        resolutionNote: '',
      },
    ],
  },
];

// ============================================================================
// AI Action 1: Draft Full Unit Blueprint (Live LLM or Offline Guided Coach)
// ============================================================================
export async function generateUnitBlueprint(cfg, { title, subject, gradeLevel, thesis, objectives }) {
  if (cfg.mode !== 'offline-coach') {
    const sys = `You are Sporos Germinator, an ethical Teacher's Assistant. Draft a compact, engaging classroom syllabus blueprint in strict JSON ONLY (no prose outside JSON). Every AI-drafted spore MUST include a thoughtful 1-minute teacher comprehensionCheck prompt verifying the teacher understands the concept and how to teach it.`;
    const usr = `Create a .sporos syllabus blueprint for:
- Title: ${title}
- Subject: ${subject}
- Grade Level: ${gradeLevel}
- Teacher's Core Idea / Thesis: ${thesis}
- Learning Objectives: ${(objectives || []).join('; ')}

Return JSON with this exact shape:
{
  "thesis": "concise 1-2 sentence inspiring unit thesis",
  "learningObjectives": ["obj 1", "obj 2", "obj 3"],
  "spores": [
    {
      "id": "sp-seed",
      "title": "...",
      "role": "seed",
      "cluster": "seed",
      "weight": 1.0,
      "trailOrder": 1,
      "layer": "probabilistic",
      "summary": "1-sentence hover summary",
      "body": "2-3 concise Markdown paragraphs with clear examples",
      "realWorldHook": "1-2 sentences answering 'when will I ever use this?'",
      "rationale": "",
      "comprehensionCheck": { "prompt": "1 thought-provoking question for the teacher", "humanResponse": "", "status": "pending" },
      "relations": []
    }
  ],
  "factoids": [
    {
      "id": "fac-1",
      "title": "Surprising neighboring-domain factoid title",
      "domain": "Neighboring Subject",
      "fact": "2-sentence memorable fact",
      "bridgeNote": "Why it connects to this unit",
      "targetSpore": "sp-2",
      "eccentricity": 0.62
    }
  ],
  "gaps": [
    {
      "id": "gap-1",
      "category": "misconception",
      "severity": "critical",
      "description": "Specific pedagogical gap or common student misconception the teacher should address",
      "status": "open",
      "resolutionNote": ""
    }
  ]
}
Include 4 spores (1 seed + 2 core concepts + 1 hands-on applied brief), 2 outer-orbit factoids from neighboring domains, and 2 constructive syllabus gaps.`;
    try {
      const parsed = await callOpenAiJson(cfg, sys, usr);
      if (Array.isArray(parsed.spores) && parsed.spores.length >= 2) {
        return { source: getAiModelLabel(cfg), data: parsed };
      }
    } catch (err) {
      return {
        source: 'offline-coach-fallback',
        warning: `Live AI error (${err.message}) — drafted locally with Guided Coach instead.`,
        data: buildOfflineCustomBlueprint({ title, subject, gradeLevel, thesis, objectives }),
      };
    }
  }

  return {
    source: 'sporos-germinator:offline-coach',
    data: buildOfflineCustomBlueprint({ title, subject, gradeLevel, thesis, objectives }),
  };
}

function buildOfflineCustomBlueprint({ title, subject, gradeLevel, thesis, objectives }) {
  const cleanTitle = String(title || 'My Interactive Unit').trim();
  const cleanSubject = String(subject || 'Interdisciplinary Studies').trim();
  const cleanGrade = String(gradeLevel || 'Grade 9').trim();
  const cleanThesis = String(thesis || '').trim() ||
    `Connect ${cleanTitle} directly to everyday life so ${cleanGrade} learners see how ${cleanSubject} works in the real world.`;
  const cleanObjs = (objectives || []).filter((o) => String(o).trim());
  const finalObjs = cleanObjs.length >= 2 ? cleanObjs : [
    `Explain the core intuition behind ${cleanTitle} in plain everyday language.`,
    `Connect ${cleanTitle} to at least two real-world tools, careers, or daily decisions.`,
    `Apply ${cleanTitle} hands-on in a guided classroom lab or worked challenge.`,
  ];

  return {
    thesis: cleanThesis,
    learningObjectives: finalObjs,
    spores: [
      {
        id: 'sp-seed',
        title: `Why ${cleanTitle} Matters (Core Seed)`,
        role: 'seed',
        cluster: 'seed',
        weight: 1.0,
        trailOrder: 1,
        layer: 'human',
        summary: `The big guiding question behind ${cleanTitle} for ${cleanGrade} learners.`,
        body: `Before memorizing definitions, start with the real puzzle behind **${cleanTitle}**.\n\n${cleanThesis}\n\nAs you explore the spores in this unit, notice how each core principle links straight into practical everyday craft.`,
        realWorldHook: `Ask students where they already encountered ${cleanTitle} this week before opening a notebook.`,
        rationale: `Frames ${cleanTitle} around a relatable curiosity hook so students immediately care why we are studying this unit.`,
        relations: [],
      },
      {
        id: 'sp-core-1',
        title: `Core Mechanism of ${cleanTitle}`,
        role: 'source',
        cluster: 'concepts',
        weight: 0.9,
        trailOrder: 2,
        layer: 'probabilistic',
        summary: `The foundational rule and mental model powering ${cleanTitle}.`,
        body: `Every strong understanding of **${cleanTitle}** rests on one clear mental model:\n\n- **What changes (inputs):** Identify the key variables students can observe or measure.\n- **What stays invariant (the rule):** State the underlying relationship simply before formal notation.\n- **Quick sanity check:** Teach students how to estimate a rough answer mentally first.`,
        realWorldHook: `Practitioners in ${cleanSubject} use this mental model daily to spot errors before building or deciding.`,
        rationale: '',
        comprehensionCheck: {
          prompt: `What is the #1 misconception your ${cleanGrade} students usually have about "${cleanTitle}", and what concrete example will you use to clear it up?`,
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-seed', type: 'buildsOn' }],
      },
      {
        id: 'sp-core-2',
        title: `Patterns & Trade-Offs in ${cleanTitle}`,
        role: 'source',
        cluster: 'inquiry',
        weight: 0.84,
        trailOrder: 3,
        layer: 'probabilistic',
        summary: `How ${cleanTitle} behaves at the edges—and what happens when real-world constraints push back.`,
        body: `Textbook examples are clean, but the real world has friction, limits, and trade-offs.\n\nCompare two contrasting cases of **${cleanTitle}** side by side:\n1. **Ideal Case:** What happens when conditions are simple and balanced?\n2. **Edge Case:** What breaks or surprises us when we push a variable to an extreme?`,
        realWorldHook: `Understanding trade-offs helps students think like designers and problem-solvers instead of rote memorizers.`,
        rationale: '',
        comprehensionCheck: {
          prompt: `Can you name one real-world edge case or failure mode in ${cleanTitle} you want students to predict in class?`,
          humanResponse: '',
          status: 'pending',
        },
        relations: [{ target: 'sp-core-1', type: 'buildsOn' }],
      },
      {
        id: 'sp-applied-lab',
        title: `Hands-On Studio: ${cleanTitle} in Action`,
        role: 'brief',
        cluster: 'applied',
        weight: 0.88,
        trailOrder: 4,
        layer: 'probabilistic',
        summary: `A 20-minute applied challenge where students put ${cleanTitle} to work on a tangible artifact.`,
        body: `Put **${cleanTitle}** into students' hands with a low-prep classroom challenge:\n\n1. **Predict First:** Have pairs sketch or estimate the outcome before testing.\n2. **Build / Test:** Run a quick hands-on measurement or mini-design.\n3. **Debrief:** Compare predictions against reality and log one personal note on this spore.`,
        realWorldHook: `Transforms ${cleanTitle} from worksheet homework into a memorable skill students can explain to their families at dinner.`,
        rationale: '',
        comprehensionCheck: {
          prompt: `What low-cost materials or quick classroom setup will make this hands-on activity realistic in your actual class period?`,
          humanResponse: '',
          status: 'pending',
        },
        relations: [
          { target: 'sp-core-1', type: 'appliesInRealWorld', transmutation: `Core ${cleanTitle} theory → a hands-on student prediction and real-world test.` },
          { target: 'sp-core-2', type: 'appliesInRealWorld' },
        ],
      },
    ],
    factoids: [
      {
        id: 'fac-history',
        title: `Historical Turning Point Behind ${cleanTitle}`,
        domain: 'History of Science & Craft',
        fact: `Long before modern textbooks, artisans and curious tinkerers discovered early forms of ${cleanTitle} through trial, error, and practical survival.`,
        bridgeNote: `Replace or customize this outer-orbit comet with your favorite surprising story from a neighboring subject!`,
        targetSpore: 'sp-core-1',
        eccentricity: 0.62,
      },
      {
        id: 'fac-nature',
        title: `Where Nature Uses ${cleanTitle}`,
        domain: 'Biology & Everyday Design',
        fact: `Living systems and everyday engineering constantly rediscover the same underlying patterns behind ${cleanTitle}—showing students that school subjects are all connected.`,
        bridgeNote: `Students spotting this grazing comet in 3D Cosmos immediately see cross-subject connections.`,
        targetSpore: 'sp-applied-lab',
        eccentricity: 0.67,
      },
    ],
    gaps: [
      {
        id: 'gap-prereq',
        category: 'progression',
        severity: 'critical',
        description: `Verify whether ${cleanGrade} learners need a 5-minute prerequisite warm-up before diving into "${cleanTitle}".`,
        status: 'open',
        resolutionNote: '',
      },
      {
        id: 'gap-differentiation',
        category: 'accessibility',
        severity: 'recommended',
        description: 'Consider adding one stretch question for fast finishers and one visual scaffold for learners who need extra support.',
        status: 'open',
        resolutionNote: '',
      },
    ],
  };
}

// ============================================================================
// AI Action 2: Generate Outer-Orbit Grazing Factoid Suggestion
// ============================================================================
export async function suggestOuterFactoid(cfg, draft) {
  const targetSpore = draft.spores[Math.min(1, Math.max(0, draft.spores.length - 1))];
  if (cfg.mode !== 'offline-coach') {
    const sys = 'You suggest 1 fascinating, historically/scientifically accurate outer-orbit factoid from a DIFFERENT discipline that connects to a classroom unit. Return strict JSON only.';
    const usr = `Unit: "${draft.title}" (${draft.subject}, ${draft.gradeLevel}). Spores: ${draft.spores.map((s) => `${s.id}:${s.title}`).join(', ')}. Existing factoids: ${(draft.factoids || []).map((f) => f.title).join(', ')}.
Return JSON: { "title": "...", "domain": "Neighboring Subject", "fact": "2 sentences", "bridgeNote": "1 sentence why it connects", "targetSpore": "${targetSpore?.id || 'sp-seed'}", "eccentricity": 0.64 }`;
    try {
      const f = await callOpenAiJson(cfg, sys, usr);
      if (f?.title && f?.fact) {
        return { id: `fac-${Date.now()}`, eccentricity: 0.64, targetSpore: targetSpore?.id || 'sp-seed', ...f };
      }
    } catch { /* fall through */ }
  }

  const domains = [
    {
      domain: 'Architecture & Urban Design',
      title: `How Cities Rely on ${draft.subject || 'This Idea'}`,
      fact: `Civil engineers and architects weave principles from ${draft.title} into bridges, transit schedules, and public parks every day—usually invisibly until something breaks.`,
      bridgeNote: 'Helps students spot classroom ideas on their walk or bus ride home.',
    },
    {
      domain: 'Music, Art & Design',
      title: `Hidden Patterns in Sound & Art`,
      fact: `Musicians, game designers, and illustrators constantly apply ideas from ${draft.title} to create rhythm, balance, and visual depth.`,
      bridgeNote: 'Hooks creative learners who don\'t initially see themselves as STEM students.',
    },
    {
      domain: 'Space & Exploration',
      title: `Extreme Constraints in Deep Space`,
      fact: `Mission planners designing satellites and Mars rovers rely on the exact same fundamentals behind ${draft.title}—except mistakes can't be fixed with a trip to the hardware store!`,
      bridgeNote: 'High-stakes aerospace context makes core classroom rules unforgettable.',
    },
  ];
  const pick = domains[(draft.factoids || []).length % domains.length];
  return {
    id: `fac-${Date.now()}`,
    ...pick,
    targetSpore: targetSpore?.id || draft.spores[0]?.id || 'sp-seed',
    eccentricity: 0.63,
  };
}

// ============================================================================
// AI Action 3: Run Bidirectional Syllabus Critic (Deterministic + Optional LLM)
// ============================================================================
export async function runSyllabusCritic(cfg, draft, deterministicAudit) {
  const newGaps = [];
  const existingDescs = new Set((draft.gaps || []).map((g) => g.description.toLowerCase()));

  // Include deterministic auto-gaps first
  for (const ag of deterministicAudit.autoGaps || []) {
    if (!existingDescs.has(ag.description.toLowerCase())) {
      newGaps.push({
        id: `gap-${Date.now()}-${newGaps.length}`,
        category: ag.category,
        severity: ag.severity,
        description: ag.description,
        status: 'open',
        resolutionNote: '',
      });
    }
  }

  if (cfg.mode !== 'offline-coach') {
    const sys = 'You are an expert curriculum coach. Review this teacher syllabus draft and return strict JSON: { "gaps": [ { "category": "misconception|accessibility|real-world|safety|progression", "severity": "critical|recommended", "description": "concise actionable pointer" } ] }. Max 2 high-value gaps.';
    const usr = `Unit: ${draft.title} (${draft.gradeLevel}, ${draft.subject}).
Objectives: ${(draft.learningObjectives || []).join('; ')}
Spores: ${draft.spores.map((s) => `${s.title} (${s.summary})`).join(' | ')}`;
    try {
      const res = await callOpenAiJson(cfg, sys, usr);
      for (const g of (res.gaps || []).slice(0, 2)) {
        if (g.description && !existingDescs.has(g.description.toLowerCase())) {
          newGaps.push({
            id: `gap-ai-${Date.now()}-${newGaps.length}`,
            category: g.category || 'pedagogy',
            severity: g.severity === 'critical' ? 'critical' : 'recommended',
            description: g.description,
            status: 'open',
            resolutionNote: '',
          });
        }
      }
      return { source: getAiModelLabel(cfg), newGaps };
    } catch { /* fall through to offline pointers */ }
  }

  // Offline smart heuristic pointers if syllabus looks thin in specific areas
  const shortSpores = draft.spores.filter((s) => String(s.body || '').trim().length < 90);
  if (shortSpores.length > 0) {
    const desc = `Expand brief explanation in "${shortSpores[0].title}" with a concrete worked example or visual analogy so students can review it offline at home.`;
    if (!existingDescs.has(desc.toLowerCase())) {
      newGaps.push({
        id: `gap-depth-${Date.now()}`,
        category: 'completeness',
        severity: 'recommended',
        description: desc,
        status: 'open',
        resolutionNote: '',
      });
    }
  }

  return { source: 'sporos-germinator:offline-coach', newGaps };
}
