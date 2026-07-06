import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dataDir = path.join(root, "public", "data");

const casesUrls = [
  "https://cdn.jsdelivr.net/gh/freestylefly/awesome-gpt-image-2@main/data/cases.json",
  "https://raw.githubusercontent.com/freestylefly/awesome-gpt-image-2/main/data/cases.json",
];
const styleLibraryUrls = [
  "https://cdn.jsdelivr.net/gh/freestylefly/awesome-gpt-image-2@main/data/style-library.json",
  "https://raw.githubusercontent.com/freestylefly/awesome-gpt-image-2/main/data/style-library.json",
];
const imageBase =
  "https://cdn.jsdelivr.net/gh/freestylefly/awesome-gpt-image-2@main/data";
const evoBase =
  "https://cdn.jsdelivr.net/gh/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts@main";
const evoRawBase =
  "https://raw.githubusercontent.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/main";

const evoTopics = [
  {
    topic: "ad-creative",
    category: "Products & E-commerce",
    styles: ["Product", "Brand"],
    scenes: ["Commerce"],
    tags: ["Ad Creative", "Campaign"],
  },
  {
    topic: "character",
    category: "Characters & People",
    styles: ["Character"],
    scenes: ["Creative"],
    tags: ["Character"],
  },
  {
    topic: "comparison",
    category: "Other Use Cases",
    styles: ["Other Use Cases"],
    scenes: ["Creative"],
    tags: ["Comparison"],
  },
  {
    topic: "ecommerce",
    category: "Products & E-commerce",
    styles: ["Product"],
    scenes: ["Commerce"],
    tags: ["E-commerce"],
  },
  {
    topic: "portrait",
    category: "Photography & Realism",
    styles: ["Photography", "Realistic"],
    scenes: ["Creative"],
    tags: ["Portrait"],
  },
  {
    topic: "poster",
    category: "Posters & Typography",
    styles: ["Poster", "Illustration"],
    scenes: ["Creative"],
    tags: ["Typography"],
  },
  {
    topic: "ui",
    category: "UI & Interfaces",
    styles: ["UI"],
    scenes: ["Tech"],
    tags: ["Interface"],
  },
];

async function fetchJson(urls) {
  const errors = [];

  for (const url of urls) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: {
            "user-agent": "image-prompt-gallery-data-fetcher",
          },
        });

        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }

        return response.json();
      } catch (error) {
        errors.push(`${url} attempt ${attempt}: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, attempt * 650));
      }
    }
  }

  throw new Error(`Failed to fetch JSON:\n${errors.join("\n")}`);
}

async function fetchText(urls) {
  const errors = [];

  for (const url of urls) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: {
            "user-agent": "image-prompt-gallery-data-fetcher",
          },
        });

        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.includes("application/json") && url.includes("/contents/")) {
          const payload = await response.json();
          if (payload.encoding === "base64" && typeof payload.content === "string") {
            return Buffer.from(payload.content, "base64").toString("utf8");
          }
        }

        return response.text();
      } catch (error) {
        errors.push(`${url} attempt ${attempt}: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, attempt * 650));
      }
    }
  }

  throw new Error(`Failed to fetch text:\n${errors.join("\n")}`);
}

function preview(prompt, existingPreview) {
  if (typeof existingPreview === "string" && existingPreview.trim()) {
    return existingPreview.trim();
  }

  return String(prompt ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function imageUrl(imagePath) {
  if (typeof imagePath !== "string" || !imagePath) {
    return "";
  }

  if (imagePath.startsWith("http")) {
    return imagePath;
  }

  return `${imageBase}${imagePath}`;
}

function thumbnailUrl(id) {
  return `thumbnails/cases/${id}.webp`;
}

function detectVariables(prompt) {
  return /\{argument name=/.test(String(prompt ?? ""));
}

function normalizePrompt(prompt) {
  return String(prompt ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function hashPrompt(prompt) {
  return createHash("sha1").update(normalizePrompt(prompt)).digest("hex");
}

function markdownText(text) {
  return String(text ?? "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#]/g, "")
    .trim();
}

function normalizeEvoImageUrl(url) {
  if (!url) {
    return "";
  }

  const cleaned = String(url).trim();

  if (cleaned.startsWith("http")) {
    return cleaned
      .replace(evoRawBase, evoBase)
      .replace(
        "https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/blob/main",
        evoBase,
      );
  }

  if (cleaned.startsWith("/")) {
    return `${evoBase}${cleaned}`;
  }

  const relativePath = cleaned.replace(/^(\.\/)+/, "").replace(/^(\.\.\/)+/, "");
  if (relativePath.startsWith("images/") || relativePath.startsWith("cases/")) {
    return `${evoBase}/${relativePath}`;
  }

  return `${evoBase}/cases/${relativePath}`;
}

function parseEvoMarkdown(topicConfig, markdown) {
  const records = [];
  const headings = [...markdown.matchAll(/^### Case\s+(\d+):\s+(.+)$/gm)];

  for (let index = 0; index < headings.length; index += 1) {
    const match = headings[index];
    const nextMatch = headings[index + 1];
    const caseNumber = Number(match[1]);
    const heading = match[2] ?? "";
    const bodyStart = match.index + match[0].length;
    const bodyEnd = nextMatch?.index ?? markdown.length;
    const body = markdown.slice(bodyStart, bodyEnd);
    const sourceMatch = heading.match(/\[([^\]]+)\]\(([^)]+)\)/);
    const authorMatch = heading.match(/\(by\s+\[([^\]]+)\]\(([^)]+)\)\)/i);
    const imageMatch =
      body.match(/<img\s+[^>]*src="([^"]+)"/i) ??
      body.match(/!\[[^\]]*\]\(([^)]+)\)/);
    const promptMatch = body.match(/\*\*Prompt:\*\*[\s\S]*?```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)```/i);

    if (!promptMatch) {
      continue;
    }

    const prompt = promptMatch[1].trim();
    if (!prompt) {
      continue;
    }

    const sourceUrl = sourceMatch?.[2] ?? authorMatch?.[2] ?? "";
    const title = sourceMatch?.[1] ?? markdownText(heading) ?? `${topicConfig.topic} case ${caseNumber}`;
    const id = `evolink-${topicConfig.topic}-${caseNumber}`;

    records.push({
      id,
      numericId: 100000 + records.length + caseNumber,
      title,
      prompt,
      promptPreview: preview(prompt, ""),
      imageUrl: normalizeEvoImageUrl(imageMatch?.[1] ?? ""),
      thumbnailUrl: thumbnailUrl(id),
      category: topicConfig.category,
      styles: topicConfig.styles,
      scenes: topicConfig.scenes,
      tags: [...new Set([...topicConfig.tags, ...topicConfig.styles, ...topicConfig.scenes])],
      sourceRepo: "EvoLinkAI/awesome-gpt-image-2-API-and-Prompts",
      sourceLabel: authorMatch?.[1] ?? "",
      sourceUrl,
      githubUrl: `https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/blob/main/cases/${topicConfig.topic}.md#case-${caseNumber}`,
      license: "CC0-1.0",
      hasVariables: detectVariables(prompt),
      featured: false,
    });
  }

  return records;
}

const [sourceData, styleLibrary] = await Promise.all([
  fetchJson(casesUrls),
  fetchJson(styleLibraryUrls),
]);

if (!Array.isArray(sourceData.cases)) {
  throw new Error("Unexpected cases.json shape: cases is not an array");
}

const categoryMeta = new Map(
  (styleLibrary.categories ?? []).map((category) => [
    category.value,
    {
      value: category.value,
      title: category.title ?? { en: category.value, zh: category.value },
      description: category.description ?? { en: "", zh: "" },
      cover: category.cover ? imageUrl(category.cover) : "",
    },
  ]),
);

const normalizedCases = sourceData.cases.map((item) => {
  const id = `freestylefly-${item.id}`;

  return {
    id,
    numericId: item.id,
    title: item.title || item.imageAlt || `Case ${item.id}`,
    prompt: item.prompt ?? "",
    promptPreview: preview(item.prompt, item.promptPreview),
    imageUrl: imageUrl(item.image),
    thumbnailUrl: thumbnailUrl(id),
    category: item.category ?? "Other Use Cases",
    styles: Array.isArray(item.styles) ? item.styles : [],
    scenes: Array.isArray(item.scenes) ? item.scenes : [],
    tags: [...new Set([...(item.styles ?? []), ...(item.scenes ?? [])])],
    sourceRepo: "freestylefly/awesome-gpt-image-2",
    sourceLabel: item.sourceLabel ?? "",
    sourceUrl: item.sourceUrl ?? "",
    githubUrl: item.githubUrl ?? "",
    license: "MIT",
    hasVariables: detectVariables(item.prompt),
    featured: Boolean(item.featured),
  };
});

const evoMarkdownFiles = await Promise.all(
  evoTopics.map(async (topicConfig) => {
    try {
      return {
        topicConfig,
        markdown: await fetchText([
          `https://api.github.com/repos/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts/contents/cases/${topicConfig.topic}.md`,
          `${evoBase}/cases/${topicConfig.topic}.md`,
          `${evoRawBase}/cases/${topicConfig.topic}.md`,
        ]),
        error: "",
      };
    } catch (error) {
      return {
        topicConfig,
        markdown: "",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }),
);

const unavailableEvoTopics = evoMarkdownFiles.filter((item) => item.error);
for (const item of unavailableEvoTopics) {
  console.warn(`Skipped EvoLinkAI ${item.topicConfig.topic}: ${item.error.split("\n")[0]}`);
}

const evoCases = evoMarkdownFiles.flatMap(({ topicConfig, markdown }) =>
  markdown ? parseEvoMarkdown(topicConfig, markdown) : [],
);

const dedupeKeys = new Set();
const mergedCases = [];
const skippedDuplicates = [];

function duplicateKeys(item) {
  return [
    item.sourceUrl ? `source:${item.sourceUrl.toLowerCase()}` : "",
    item.prompt ? `prompt:${hashPrompt(item.prompt)}` : "",
    item.imageUrl ? `image:${item.imageUrl.toLowerCase()}` : "",
  ].filter(Boolean);
}

for (const item of normalizedCases) {
  mergedCases.push(item);
  for (const key of duplicateKeys(item)) {
    dedupeKeys.add(key);
  }
}

for (const item of evoCases) {
  const keys = duplicateKeys(item);
  if (keys.some((key) => dedupeKeys.has(key))) {
    skippedDuplicates.push(item);
    continue;
  }

  mergedCases.push(item);
  for (const key of keys) {
    dedupeKeys.add(key);
  }
}

const categories = sourceData.categories;
const styles = [...new Set([...sourceData.styles, ...mergedCases.flatMap((item) => item.styles)])].sort();
const scenes = [...new Set([...sourceData.scenes, ...mergedCases.flatMap((item) => item.scenes)])].sort();

const categoryCounts = mergedCases.reduce((counts, item) => {
  counts[item.category] = (counts[item.category] ?? 0) + 1;
  return counts;
}, {});

const meta = {
  repository: "combined",
  sourceRepositories: [
    {
      repo: "freestylefly/awesome-gpt-image-2",
      license: "MIT",
      imported: normalizedCases.length,
      rawRecords: normalizedCases.length,
      skippedDuplicates: 0,
    },
    ...(evoCases.length
      ? [
          {
            repo: "EvoLinkAI/awesome-gpt-image-2-API-and-Prompts",
            license: "CC0-1.0",
            imported: evoCases.length - skippedDuplicates.length,
            rawRecords: evoCases.length,
            skippedDuplicates: skippedDuplicates.length,
          },
        ]
      : []),
  ],
  unavailableSources: unavailableEvoTopics.length
    ? [
        {
          repo: "EvoLinkAI/awesome-gpt-image-2-API-and-Prompts",
          reason: "The upstream repository is unavailable.",
          topics: unavailableEvoTopics.map((item) => item.topicConfig.topic),
        },
      ]
    : [],
  totalCases: mergedCases.length,
  rawPromptRecords: normalizedCases.length + evoCases.length,
  skippedDuplicates: skippedDuplicates.length,
  categories: categories.map((value) => ({
    value,
    count: categoryCounts[value] ?? 0,
    title: categoryMeta.get(value)?.title ?? { en: value, zh: value },
    description: categoryMeta.get(value)?.description ?? { en: "", zh: "" },
    cover: categoryMeta.get(value)?.cover ?? "",
  })),
  styles,
  scenes,
  generatedAt: new Date().toISOString(),
};

await mkdir(dataDir, { recursive: true });
await Promise.all([
  writeFile(
    path.join(dataDir, "generated-cases.json"),
    `${JSON.stringify(mergedCases, null, 2)}\n`,
  ),
  writeFile(path.join(dataDir, "generated-meta.json"), `${JSON.stringify(meta, null, 2)}\n`),
]);

console.log(
  `Fetched ${mergedCases.length} cases (${normalizedCases.length} freestylefly + ${evoCases.length - skippedDuplicates.length} EvoLinkAI, ${skippedDuplicates.length} duplicates skipped), ${meta.categories.length} categories, ${meta.styles.length} styles, ${meta.scenes.length} scenes.`,
);
