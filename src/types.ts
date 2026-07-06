export type PromptCase = {
  id: string;
  numericId: number;
  title: string;
  prompt: string;
  promptPreview: string;
  imageUrl: string;
  thumbnailUrl?: string;
  category: string;
  styles: string[];
  scenes: string[];
  tags: string[];
  sourceRepo: string;
  sourceLabel: string;
  sourceUrl: string;
  githubUrl: string;
  license: string;
  hasVariables: boolean;
  featured: boolean;
};

export type CategoryMeta = {
  value: string;
  count: number;
  title: {
    en: string;
    zh: string;
  };
  description: {
    en: string;
    zh: string;
  };
  cover: string;
};

export type GalleryMeta = {
  repository: string;
  sourceRepositories: Array<{
    repo: string;
    license: string;
    imported: number;
    rawRecords: number;
    skippedDuplicates: number;
  }>;
  totalCases: number;
  rawPromptRecords: number;
  skippedDuplicates: number;
  categories: CategoryMeta[];
  styles: string[];
  scenes: string[];
  generatedAt: string;
};
