import { access, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const casesPath = path.join(root, "public", "data", "generated-cases.json");
const thumbnailRoot = path.join(root, "public", "thumbnails", "cases");
const concurrency = Number(process.env.THUMBNAIL_CONCURRENCY ?? 8);
const imageTimeoutMs = Number(process.env.THUMBNAIL_TIMEOUT_MS ?? 35000);

function toRawGithubUrl(url) {
  return url.replace(
    /^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^@]+)@main\/(.+)$/,
    "https://raw.githubusercontent.com/$1/$2/main/$3",
  );
}

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function fetchImageBuffer(url) {
  const urls = url.includes("cdn.jsdelivr.net/gh/") ? [url, toRawGithubUrl(url)] : [url];
  const errors = [];

  for (const candidateUrl of urls) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), imageTimeoutMs);

      try {
        const response = await fetch(candidateUrl, {
          signal: controller.signal,
          headers: {
            "user-agent": "image-prompt-gallery-thumbnailer",
          },
        });

        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }

        return Buffer.from(await response.arrayBuffer());
      } catch (error) {
        errors.push(`${candidateUrl} attempt ${attempt}: ${error.message}`);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  throw new Error(errors.join("; "));
}

async function createThumbnail(item) {
  if (!item.imageUrl || !item.thumbnailUrl) {
    return { status: "skipped", id: item.id, reason: "missing image url" };
  }

  const relativePath = item.thumbnailUrl.replace(/^\/+/, "");
  const outputPath = path.join(root, "public", relativePath);

  if (await pathExists(outputPath)) {
    return { status: "cached", id: item.id };
  }

  await mkdir(path.dirname(outputPath), { recursive: true });

  try {
    const imageBuffer = await fetchImageBuffer(item.imageUrl);
    await sharp(imageBuffer, { failOn: "none" })
      .rotate()
      .resize(420, 420, { fit: "cover", position: "attention" })
      .webp({ quality: 74, effort: 4 })
      .toFile(outputPath);

    return { status: "created", id: item.id };
  } catch (error) {
    return {
      status: "failed",
      id: item.id,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function runPool(items, worker) {
  let index = 0;
  const results = [];

  async function next() {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      const result = await worker(items[currentIndex], currentIndex);
      results[currentIndex] = result;

      if ((currentIndex + 1) % 25 === 0 || currentIndex === items.length - 1) {
        const created = results.filter((item) => item?.status === "created").length;
        const cached = results.filter((item) => item?.status === "cached").length;
        const failed = results.filter((item) => item?.status === "failed").length;
        console.log(`Thumbnail progress ${currentIndex + 1}/${items.length}: ${created} created, ${cached} cached, ${failed} failed.`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, next));
  return results;
}

const cases = JSON.parse(await readFile(casesPath, "utf8"));
await mkdir(thumbnailRoot, { recursive: true });

const results = await runPool(cases, createThumbnail);
const summary = {
  created: results.filter((item) => item.status === "created").length,
  cached: results.filter((item) => item.status === "cached").length,
  skipped: results.filter((item) => item.status === "skipped").length,
  failed: results.filter((item) => item.status === "failed").length,
};

console.log(`Generated thumbnails: ${summary.created} created, ${summary.cached} cached, ${summary.skipped} skipped, ${summary.failed} failed.`);

const failures = results.filter((item) => item.status === "failed");
if (failures.length) {
  console.warn("Thumbnail failures:");
  for (const failure of failures.slice(0, 20)) {
    console.warn(`${failure.id}: ${failure.reason}`);
  }
}
