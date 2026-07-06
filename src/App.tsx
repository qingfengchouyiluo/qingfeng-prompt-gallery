import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Grid2X2,
  Grid3X3,
  History,
  ImageIcon,
  Loader2,
  Maximize2,
  Search,
  Star,
  Wind,
  X,
} from "lucide-react";
import {
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from "react";
import type { GalleryMeta, PromptCase } from "./types";

const favoritesStorageKey = "image-prompt-gallery:favorites";
const historyStorageKey = "image-prompt-gallery:history";
const transparentPixel =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

type GalleryMode = "all" | "favorites" | "history";
type SortMode = "latest" | "oldest" | "title";
type DensityMode = "compact" | "balanced" | "comfortable" | "showcase";
type GalleryData = {
  cases: PromptCase[];
  meta: GalleryMeta;
};

const emptyMeta: GalleryMeta = {
  repository: "combined",
  sourceRepositories: [],
  totalCases: 0,
  rawPromptRecords: 0,
  skippedDuplicates: 0,
  categories: [],
  styles: [],
  scenes: [],
  generatedAt: "",
};

const modeLabels: Record<GalleryMode, string> = {
  all: "提示词实验室",
  favorites: "收藏夹",
  history: "历史记录",
};

const densityLabels: Record<DensityMode, string> = {
  compact: "小图",
  balanced: "标准",
  comfortable: "大图",
  showcase: "超大",
};

const densityPageSize: Record<DensityMode, number> = {
  compact: 84,
  balanced: 60,
  comfortable: 40,
  showcase: 24,
};

const preferredCategoryOrder = [
  "Photography & Realism",
  "Illustration & Art",
  "Charts & Infographics",
  "UI & Interfaces",
  "Brand & Logos",
  "Characters & People",
  "Architecture & Spaces",
  "Products & E-commerce",
  "Other Use Cases",
  "Posters & Typography",
  "Scenes & Storytelling",
  "History & Classical Themes",
  "Documents & Publishing",
];

async function fetchGalleryData(): Promise<GalleryData> {
  const dataBasePath = `${import.meta.env.BASE_URL}data`;
  const [casesResponse, metaResponse] = await Promise.all([
    fetch(`${dataBasePath}/generated-cases.json`),
    fetch(`${dataBasePath}/generated-meta.json`),
  ]);

  if (!casesResponse.ok || !metaResponse.ok) {
    throw new Error("数据文件加载失败，请先运行 npm run fetch:data。");
  }

  const [loadedCases, loadedMeta] = await Promise.all([
    casesResponse.json(),
    metaResponse.json(),
  ]);

  if (!Array.isArray(loadedCases)) {
    throw new Error("generated-cases.json 格式不正确。");
  }

  return {
    cases: loadedCases as PromptCase[],
    meta: loadedMeta as GalleryMeta,
  };
}

async function copyPrompt(prompt: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(prompt);
      return;
    } catch {
      // Fall through to the textarea fallback for browsers that block clipboard access.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = prompt;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function readStoredIdSet(key: string) {
  try {
    const value = window.localStorage.getItem(key);
    const parsed = value ? JSON.parse(value) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set<string>();
  }
}

function readStoredIdList(key: string) {
  try {
    const value = window.localStorage.getItem(key);
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function categoryLabel(meta: GalleryMeta, value: string) {
  return meta.categories.find((item) => item.value === value)?.title.zh ?? value;
}

function includesText(item: PromptCase, query: string) {
  if (!query) {
    return true;
  }

  const haystack = [
    item.title,
    item.prompt,
    item.category,
    item.sourceLabel,
    item.sourceRepo,
    item.styles.join(" "),
    item.scenes.join(" "),
    item.tags.join(" "),
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

function sortCases(items: PromptCase[], sortMode: SortMode) {
  const sorted = [...items];

  if (sortMode === "oldest") {
    return sorted.sort((a, b) => a.numericId - b.numericId);
  }

  if (sortMode === "title") {
    return sorted.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  }

  return sorted.sort((a, b) => b.numericId - a.numericId);
}

function repoLabel(repo: string) {
  if (repo.startsWith("freestylefly/")) {
    return "freestylefly";
  }

  if (repo.startsWith("EvoLinkAI/")) {
    return "EvoLinkAI";
  }

  return repo;
}

function handleImageError(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;

  if (image.dataset.fullSrc && !image.dataset.usedFullImage) {
    image.dataset.usedFullImage = "true";
    image.src = image.dataset.fullSrc;
    return;
  }

  if (!image.dataset.usedRawSource && image.src.includes("cdn.jsdelivr.net/gh/")) {
    image.dataset.usedRawSource = "true";
    image.src = image.src.replace(
      /^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^@]+)@main\/(.+)$/,
      "https://raw.githubusercontent.com/$1/$2/main/$3",
    );
    return;
  }

  if (image.classList.contains("imageFallback")) {
    return;
  }

  image.classList.add("imageFallback");
  image.alt = "图片暂不可用";
  image.src = transparentPixel;
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
}

function App() {
  const [galleryData, setGalleryData] = useState<GalleryData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [style, setStyle] = useState("All");
  const [scene, setScene] = useState("All");
  const [sourceRepo, setSourceRepo] = useState("All");
  const [mode, setMode] = useState<GalleryMode>("all");
  const [sortMode, setSortMode] = useState<SortMode>("latest");
  const [density, setDensity] = useState<DensityMode>("balanced");
  const [visibleCount, setVisibleCount] = useState(densityPageSize.balanced);
  const [selectedId, setSelectedId] = useState("");
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => readStoredIdSet(favoritesStorageKey));
  const [historyIds, setHistoryIds] = useState<string[]>(() => readStoredIdList(historyStorageKey));
  const [loadedImageIds, setLoadedImageIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState("");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const modalCloseButtonRef = useRef<HTMLButtonElement>(null);
  const densityAnchorRef = useRef<{ id: string; offset: number } | null>(null);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  const cases = galleryData?.cases ?? [];
  const meta = galleryData?.meta ?? emptyMeta;
  const pageSize = densityPageSize[density];

  const getCategoryLabel = (value: string) => categoryLabel(meta, value);

  const orderedCategories = useMemo(
    () =>
      [...meta.categories].sort((a, b) => {
        const aIndex = preferredCategoryOrder.indexOf(a.value);
        const bIndex = preferredCategoryOrder.indexOf(b.value);
        return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
      }),
    [meta.categories],
  );

  const categoryTabs = [
    { value: "All", label: "全部", count: cases.length },
    ...orderedCategories.map((item) => ({
      value: item.value,
      label: item.title.zh,
      count: item.count,
    })),
  ];
  const primaryCategoryTabs = categoryTabs.slice(0, 10);
  const overflowCategoryTabs = categoryTabs.slice(10);

  const baseCases = useMemo(() => {
    if (mode === "favorites") {
      return cases.filter((item) => favoriteIds.has(item.id));
    }

    if (mode === "history") {
      return historyIds
        .map((id) => cases.find((item) => item.id === id))
        .filter((item): item is PromptCase => item !== undefined);
    }

    return cases;
  }, [cases, favoriteIds, historyIds, mode]);

  const filteredCases = useMemo(() => {
    const filtered = baseCases.filter((item) => {
      const categoryMatch = category === "All" || item.category === category;
      const styleMatch = style === "All" || item.styles.includes(style);
      const sceneMatch = scene === "All" || item.scenes.includes(scene);
      const sourceMatch = sourceRepo === "All" || item.sourceRepo === sourceRepo;
      return categoryMatch && styleMatch && sceneMatch && sourceMatch && includesText(item, deferredQuery);
    });

    return sortCases(filtered, sortMode);
  }, [baseCases, category, deferredQuery, scene, sortMode, sourceRepo, style]);

  const visibleCases = filteredCases.slice(0, Math.min(visibleCount, filteredCases.length));
  const shownCount = visibleCases.length;
  const remainingCount = Math.max(0, filteredCases.length - shownCount);
  const hasMoreCases = remainingCount > 0;
  const selectedCase = cases.find((item) => item.id === selectedId) ?? null;
  const selectedIndex = selectedCase
    ? Math.max(0, filteredCases.findIndex((item) => item.id === selectedCase.id))
    : -1;
  const relatedCases = selectedCase
    ? cases
        .filter((item) => item.id !== selectedCase.id && item.category === selectedCase.category)
        .slice(0, 5)
    : [];

  useEffect(() => {
    let active = true;

    fetchGalleryData()
      .then((data) => {
        if (active) {
          setGalleryData(data);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(error instanceof Error ? error.message : "数据加载失败。");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(favoritesStorageKey, JSON.stringify([...favoriteIds]));
  }, [favoriteIds]);

  useEffect(() => {
    window.localStorage.setItem(historyStorageKey, JSON.stringify(historyIds));
  }, [historyIds]);

  useEffect(() => {
    setVisibleCount(densityPageSize[density]);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [category, deferredQuery, filteredCases.length, mode, scene, sortMode, sourceRepo, style]);

  useEffect(() => {
    const anchor = densityAnchorRef.current;

    if (!anchor) {
      return;
    }

    densityAnchorRef.current = null;

    window.requestAnimationFrame(() => {
      const target = [...document.querySelectorAll<HTMLElement>(".galleryCard[data-case-id]")].find(
        (item) => item.dataset.caseId === anchor.id,
      );

      if (!target) {
        return;
      }

      const filterBottom = document.querySelector(".filterDeck")?.getBoundingClientRect().bottom ?? 0;
      const desiredTop = Math.max(12, filterBottom + 12) + anchor.offset;
      const nextTop = window.scrollY + target.getBoundingClientRect().top - desiredTop;
      window.scrollTo({ top: Math.max(0, nextTop), behavior: "auto" });
    });
  }, [density]);

  useEffect(() => {
    const target = loadMoreRef.current;

    if (!target || !hasMoreCases) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((current) => Math.min(filteredCases.length, current + pageSize));
        }
      },
      { rootMargin: "720px 0px" },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [filteredCases.length, hasMoreCases, pageSize]);

  useEffect(() => {
    if (!selectedCase) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => modalCloseButtonRef.current?.focus(), 0);

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedCase]);

  useEffect(() => {
    function handleKeydown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }

      if (event.key === "Escape" && selectedCase) {
        setSelectedId("");
      }

      if (selectedCase && event.key === "ArrowLeft" && !isEditableTarget(event.target)) {
        event.preventDefault();
        openByOffset(-1);
      }

      if (selectedCase && event.key === "ArrowRight" && !isEditableTarget(event.target)) {
        event.preventDefault();
        openByOffset(1);
      }

      if (
        selectedCase &&
        (event.metaKey || event.ctrlKey) &&
        event.key === "Enter" &&
        !isEditableTarget(event.target)
      ) {
        event.preventDefault();
        void handleCopy(selectedCase);
      }
    }

    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  });

  function rememberCase(id: string) {
    setHistoryIds((current) => [id, ...current.filter((item) => item !== id)].slice(0, 60));
  }

  function openCase(id: string) {
    setSelectedId(id);
    rememberCase(id);
  }

  function markImageLoaded(id: string) {
    setLoadedImageIds((current) => {
      if (current.has(id)) {
        return current;
      }

      const next = new Set(current);
      next.add(id);
      return next;
    });
  }

  function openByOffset(offset: number) {
    if (!filteredCases.length || selectedIndex < 0) {
      return;
    }

    const nextIndex = Math.min(filteredCases.length - 1, Math.max(0, selectedIndex + offset));
    openCase(filteredCases[nextIndex].id);
  }

  function getCurrentScrollAnchor() {
    const filterBottom = document.querySelector(".filterDeck")?.getBoundingClientRect().bottom ?? 0;
    const topEdge = Math.max(12, filterBottom + 12);
    const cards = [...document.querySelectorAll<HTMLElement>(".galleryCard[data-case-id]")];
    const target = cards.find((item) => item.getBoundingClientRect().bottom > topEdge) ?? cards[0];

    if (!target?.dataset.caseId) {
      return null;
    }

    return {
      id: target.dataset.caseId,
      offset: target.getBoundingClientRect().top - topEdge,
    };
  }

  function updateDensity(value: DensityMode) {
    if (value === density) {
      return;
    }

    const nextPageSize = densityPageSize[value];
    const isNearTop = window.scrollY < 32;

    if (isNearTop && visibleCount <= pageSize) {
      setVisibleCount(Math.min(filteredCases.length, nextPageSize));
    } else {
      densityAnchorRef.current = getCurrentScrollAnchor();
    }

    setDensity(value);
  }

  function updateCategory(value: string) {
    startTransition(() => {
      setCategory(value);
    });
  }

  async function handleCopy(item: PromptCase) {
    await copyPrompt(item.prompt);
    setCopiedId(item.id);
    rememberCase(item.id);
    window.setTimeout(() => setCopiedId((current) => (current === item.id ? "" : current)), 1800);
  }

  function toggleFavorite(id: string) {
    setFavoriteIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function clearFilters() {
    setQuery("");
    setCategory("All");
    setStyle("All");
    setScene("All");
    setSourceRepo("All");
    setSortMode("latest");
  }

  if (loadError) {
    return (
      <div className="stateShell">
        <div className="stateCard">
          <AlertCircle size={32} />
          <h1>数据加载失败</h1>
          <p>{loadError}</p>
        </div>
      </div>
    );
  }

  if (!galleryData) {
    return (
      <div className="stateShell">
        <div className="stateCard">
          <Loader2 className="spinIcon" size={34} />
          <h1>正在加载提示词库</h1>
          <p>正在读取去重后的双仓库数据...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`galleryShell density-${density}`}>
      <header className="galleryHeader">
        <div className="brandCluster" aria-label="轻风愁亦落的prompt 库">
          <div className="brandSeal" aria-hidden="true">
            <Wind className="brandWind" size={27} strokeWidth={1.65} />
          </div>
          <div className="brandLockup">
            <span className="brandEyebrow">QINGFENG PROMPTS</span>
            <h1>
              <span>轻风愁亦落</span>
              <em>的prompt 库</em>
            </h1>
          </div>
        </div>

        <label className="globalSearch">
          <Search size={20} />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索提示词、主题、风格、作者、标签..."
          />
          <span>Ctrl K</span>
        </label>

        <nav className="modeNav" aria-label="视图">
          {(["all", "favorites", "history"] as GalleryMode[]).map((item) => (
            <button
              key={item}
              type="button"
              className={mode === item ? "modeButton active" : "modeButton"}
              onClick={() => setMode(item)}
              aria-label={modeLabels[item]}
              aria-pressed={mode === item}
              title={modeLabels[item]}
            >
              {item === "all" ? <Grid3X3 size={19} /> : null}
              {item === "favorites" ? <Star size={19} /> : null}
              {item === "history" ? <History size={19} /> : null}
              <span>{modeLabels[item]}</span>
            </button>
          ))}
        </nav>
      </header>

      <section className="categoryRail" aria-label="分类">
        {primaryCategoryTabs.map((item) => (
          <button
            key={item.value}
            type="button"
            className={category === item.value ? "categoryTab active" : "categoryTab"}
            onClick={() => updateCategory(item.value)}
            aria-pressed={category === item.value}
            title={`${item.label} ${item.count}`}
          >
            <span>{item.label}</span>
            <strong>{item.count}</strong>
          </button>
        ))}
        <button
          className={showMoreFilters ? "categoryTab more active" : "categoryTab more"}
          type="button"
          onClick={() => setShowMoreFilters((current) => !current)}
          aria-expanded={showMoreFilters}
          aria-controls="overflow-categories"
          title="更多分类"
        >
          <span>更多</span>
          <ChevronDown size={16} />
        </button>
      </section>

      <section className="filterDeck" aria-label="筛选">
        <label>
          <span>风格</span>
          <select value={style} onChange={(event) => setStyle(event.target.value)}>
            <option value="All">全部风格</option>
            {meta.styles.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>场景</span>
          <select value={scene} onChange={(event) => setScene(event.target.value)}>
            <option value="All">全部场景</option>
            {meta.scenes.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>

        <div className="sourceToggles" role="group" aria-label="来源">
          <span>来源</span>
          <button
            type="button"
            className={sourceRepo === "All" ? "sourceToggle active" : "sourceToggle"}
            onClick={() => setSourceRepo("All")}
            aria-pressed={sourceRepo === "All"}
            title="全部来源"
          >
            全部
          </button>
          {meta.sourceRepositories.map((item) => (
            <button
              type="button"
              key={item.repo}
              className={sourceRepo === item.repo ? "sourceToggle active" : "sourceToggle"}
              onClick={() => setSourceRepo(item.repo)}
              aria-pressed={sourceRepo === item.repo}
              title={repoLabel(item.repo)}
            >
              {repoLabel(item.repo)}
            </button>
          ))}
        </div>

        <label>
          <span>排序</span>
          <select value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}>
            <option value="latest">最新发布</option>
            <option value="oldest">最早发布</option>
            <option value="title">标题</option>
          </select>
        </label>

        <div className="densityControl" role="group" aria-label="密度">
          <span>密度</span>
          {(["compact", "balanced", "comfortable", "showcase"] as DensityMode[]).map((item) => (
            <button
              type="button"
              key={item}
              className={density === item ? "densityButton active" : "densityButton"}
              onClick={() => updateDensity(item)}
              aria-pressed={density === item}
              title={densityLabels[item]}
            >
              {item === "compact" || item === "balanced" ? <Grid3X3 size={16} /> : <Grid2X2 size={16} />}
              <span>{densityLabels[item]}</span>
            </button>
          ))}
        </div>

        <button className="clearFilters" type="button" onClick={clearFilters} title="清空筛选">
          清空
        </button>
      </section>

      {showMoreFilters ? (
        <section className="overflowFilters" id="overflow-categories">
          <div>
            <span>更多分类</span>
            <div className="filterChips">
              {overflowCategoryTabs.map((item) => (
                <button
                  className={category === item.value ? "chip active" : "chip"}
                  type="button"
                  key={item.value}
                  onClick={() => updateCategory(item.value)}
                >
                  {item.label} {item.count}
                </button>
              ))}
            </div>
          </div>
          <div className="dedupeNote">
            <span>去重规则</span>
            <strong>{meta.skippedDuplicates.toLocaleString()} 条重复已跳过</strong>
            <p>同来源链接、同提示词或同图片只保留一条，优先保留 freestylefly。</p>
          </div>
        </section>
      ) : null}

      <main className="galleryWorkspace">
        <div className="resultSummary">
          <div>
            <h2>图片索引</h2>
            <p>
              当前 {filteredCases.length.toLocaleString()} 条 · 已显示 {shownCount.toLocaleString()} 张 · 每批 {pageSize} 张
            </p>
          </div>
          <div className="summaryPills">
            <span>{category === "All" ? "全部分类" : getCategoryLabel(category)}</span>
            <span>{sourceRepo === "All" ? "全部来源" : repoLabel(sourceRepo)}</span>
          </div>
        </div>

        {visibleCases.length ? (
          <section className="imageGrid" aria-label="图片结果">
            {visibleCases.map((item, index) => (
              <article
                key={item.id}
                className="galleryCard"
                data-case-id={item.id}
                onClick={() => openCase(item.id)}
              >
                <button
                  className={loadedImageIds.has(item.id) ? "imageButton loaded" : "imageButton"}
                  type="button"
                  aria-label={`打开 ${item.title}`}
                  title={item.title}
                >
                  <img
                    src={item.thumbnailUrl || item.imageUrl}
                    data-full-src={item.imageUrl}
                    alt={item.title}
                    loading={index < 8 ? "eager" : "lazy"}
                    fetchPriority={index < 8 ? "high" : "auto"}
                    decoding="async"
                    onLoad={() => markImageLoaded(item.id)}
                    onError={handleImageError}
                  />
                </button>
                <div className="cardBody">
                  <h3>{item.title}</h3>
                  <div className="cardMeta">
                    <span className="softBadge">{getCategoryLabel(item.category)}</span>
                    <span className="sourceBadge">{repoLabel(item.sourceRepo)}</span>
                  </div>
                  <div className="cardActions">
                    <button
                      type="button"
                      className={favoriteIds.has(item.id) ? "iconAction active" : "iconAction"}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleFavorite(item.id);
                      }}
                      aria-label={favoriteIds.has(item.id) ? "取消收藏" : "收藏"}
                      aria-pressed={favoriteIds.has(item.id)}
                      title={favoriteIds.has(item.id) ? "取消收藏" : "收藏"}
                    >
                      <Star size={16} />
                    </button>
                    <button
                      type="button"
                      className="iconAction"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleCopy(item);
                      }}
                      aria-label="复制提示词"
                      title={copiedId === item.id ? "已复制" : "复制提示词"}
                    >
                      {copiedId === item.id ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        ) : (
          <div className="emptyPanel">
            <ImageIcon size={34} />
            <h3>没有匹配结果</h3>
            <p>换个关键词，或清空筛选。</p>
            <button type="button" onClick={clearFilters}>
              清空筛选
            </button>
          </div>
        )}

        {filteredCases.length ? (
          <div className="loadMorePanel" ref={loadMoreRef}>
            {hasMoreCases ? (
              <>
                <p>
                  向下滑动继续加载 · 还剩 {remainingCount.toLocaleString()} 张
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleCount((current) => Math.min(filteredCases.length, current + pageSize))}
                >
                  加载更多 {Math.min(pageSize, remainingCount)} 张
                </button>
              </>
            ) : (
              <p>当前筛选下的图片已全部加载</p>
            )}
          </div>
        ) : null}
      </main>

      {selectedCase ? (
        <div className="lightboxOverlay" role="dialog" aria-modal="true" aria-labelledby="lightbox-title">
          <button className="overlayScrim" type="button" onClick={() => setSelectedId("")} aria-label="关闭" title="关闭" />
          <section className="lightboxPanel">
            <div className={loadedImageIds.has(selectedCase.id) ? "lightboxImageWrap loaded" : "lightboxImageWrap"}>
              <button
                type="button"
                className="lightboxArrow left"
                onClick={() => openByOffset(-1)}
                disabled={selectedIndex <= 0}
                aria-label="上一张"
                title="上一张"
              >
                <ChevronLeft size={22} />
              </button>
              <img
                src={selectedCase.imageUrl}
                alt={selectedCase.title}
                decoding="async"
                onLoad={() => markImageLoaded(selectedCase.id)}
                onError={handleImageError}
              />
              <button
                type="button"
                className="lightboxArrow right"
                onClick={() => openByOffset(1)}
                disabled={selectedIndex >= filteredCases.length - 1}
                aria-label="下一张"
                title="下一张"
              >
                <ChevronRight size={22} />
              </button>
            </div>

            <aside className="lightboxInfo">
              <div className="modalTitleRow">
                <div>
                  <h2 id="lightbox-title">{selectedCase.title}</h2>
                  <div className="modalBadges">
                    <span className="softBadge">{getCategoryLabel(selectedCase.category)}</span>
                    <span className="sourceBadge">{repoLabel(selectedCase.sourceRepo)}</span>
                  </div>
                </div>
                <div className="modalIconActions">
                  <button
                    type="button"
                    className={favoriteIds.has(selectedCase.id) ? "iconAction active" : "iconAction"}
                    onClick={() => toggleFavorite(selectedCase.id)}
                    aria-label={favoriteIds.has(selectedCase.id) ? "取消收藏" : "收藏"}
                    aria-pressed={favoriteIds.has(selectedCase.id)}
                    title={favoriteIds.has(selectedCase.id) ? "取消收藏" : "收藏"}
                  >
                    <Star size={20} />
                  </button>
                  <a
                    className="iconAction"
                    href={selectedCase.githubUrl || selectedCase.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="打开来源"
                    title="打开来源"
                  >
                    <Maximize2 size={19} />
                  </a>
                  <button
                    ref={modalCloseButtonRef}
                    type="button"
                    className="iconAction"
                    onClick={() => setSelectedId("")}
                    aria-label="关闭"
                    title="关闭"
                  >
                    <X size={21} />
                  </button>
                </div>
              </div>

              <div className="promptBlock">
                <div className="promptBlockHeader">
                  <span>提示词</span>
                  <button type="button" className="copyMain" onClick={() => handleCopy(selectedCase)} title="复制提示词">
                    {copiedId === selectedCase.id ? <Check size={18} /> : <Copy size={18} />}
                    {copiedId === selectedCase.id ? "已复制" : "复制提示词"}
                  </button>
                </div>
                <pre>{selectedCase.prompt}</pre>
              </div>

              <dl className="modalFacts">
                <div>
                  <dt>序号</dt>
                  <dd>{selectedIndex + 1 || selectedCase.numericId}</dd>
                </div>
                <div>
                  <dt>模型</dt>
                  <dd>GPT Image 2</dd>
                </div>
                <div>
                  <dt>许可证</dt>
                  <dd>{selectedCase.license}</dd>
                </div>
                <div>
                  <dt>来源</dt>
                  <dd>{repoLabel(selectedCase.sourceRepo)}</dd>
                </div>
                <div>
                  <dt>作者</dt>
                  <dd>{selectedCase.sourceLabel || "未标注"}</dd>
                </div>
                <div>
                  <dt>风格</dt>
                  <dd>{selectedCase.styles.join(", ") || "未标注"}</dd>
                </div>
                <div>
                  <dt>场景</dt>
                  <dd>{selectedCase.scenes.join(", ") || "未标注"}</dd>
                </div>
                <div>
                  <dt>标签</dt>
                  <dd>{selectedCase.tags.slice(0, 8).join(", ") || "未标注"}</dd>
                </div>
              </dl>

              {relatedCases.length ? (
                <div className="relatedStrip">
                  <h3>相关案例</h3>
                  <div>
                    {relatedCases.map((item) => (
                      <button
                        key={item.id}
                        className={loadedImageIds.has(item.id) ? "loaded" : ""}
                        type="button"
                        onClick={() => openCase(item.id)}
                        title={item.title}
                      >
                        <img
                          src={item.thumbnailUrl || item.imageUrl}
                          data-full-src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          onLoad={() => markImageLoaded(item.id)}
                          onError={handleImageError}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </aside>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default App;
