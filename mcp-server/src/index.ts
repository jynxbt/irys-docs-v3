#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import matter from "gray-matter";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Types
interface CacheEntry {
  path: string;
  content: string;
}

interface Cache {
  lastUpdated: string;
  files: CacheEntry[];
}

interface NavItem {
  title: string;
  path: string;
  children?: NavItem[];
}

interface SearchResult {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

// Find the docs root directory (look for app/_content)
async function findDocsRoot(): Promise<string> {
  // Try relative to the mcp-server directory
  const possiblePaths = [
    path.resolve(__dirname, "../../app/_content"),
    path.resolve(__dirname, "../../../app/_content"),
    path.resolve(process.cwd(), "app/_content"),
    path.resolve(process.cwd(), "../app/_content"),
  ];

  for (const p of possiblePaths) {
    try {
      await fs.access(p);
      return path.dirname(p); // Return parent (project root)
    } catch {
      continue;
    }
  }

  throw new Error("Could not find Irys docs directory. Make sure you're running from the irys-docs project.");
}

let docsRoot: string;
let cache: Cache | null = null;

// Load the pre-built cache
async function loadCache(): Promise<Cache> {
  if (cache) return cache;

  const cachePath = path.join(docsRoot, "actions/cache.json");
  try {
    const data = await fs.readFile(cachePath, "utf-8");
    cache = JSON.parse(data) as Cache;
    return cache;
  } catch {
    // If cache doesn't exist, build it dynamically
    return buildCache();
  }
}

// Build cache dynamically by reading MDX files
async function buildCache(): Promise<Cache> {
  const contentDir = path.join(docsRoot, "app/_content");
  const files: CacheEntry[] = [];

  async function walkDir(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await walkDir(fullPath);
      } else if (entry.name.endsWith(".mdx")) {
        const content = await fs.readFile(fullPath, "utf-8");
        const relativePath = fullPath
          .replace(contentDir, "")
          .replace(".mdx", "");

        files.push({
          path: relativePath,
          content: removeMarkdown(content),
        });
      }
    }
  }

  await walkDir(contentDir);

  cache = {
    lastUpdated: new Date().toISOString(),
    files,
  };

  return cache;
}

// Remove markdown formatting (simplified version)
function removeMarkdown(markdown: string): string {
  let output = markdown.trim();

  // Remove imports
  output = output.replace(/import .*? from ".*?"/g, "");

  // Remove horizontal rules, headers, code blocks
  output = output
    .replace(/^(-\s*?|\*\s*?|_\s*?){3,}\s*$/gm, "")
    .replace(/\n={2,}/g, "\n")
    .replace(/~{3}.*\n/g, "")
    .replace(/`{3}.*\n/g, "")
    .replace(/^[=\-]{2,}\s*$/g, "")
    .replace(/^(\n)?\s{0,}#{1,6}\s+|(\s{0,}#{1,6}\s+)?(\n)?\s{0,}$/gm, "");

  // Remove HTML tags
  output = output.replace(/<[^>]*>/g, "");

  // Remove list leaders
  output = output.replace(/^([\s\t]*)([*\-+]|\d+\.)\s+/gm, "$1");

  // Remove images and links
  output = output
    .replace(/~~/g, "")
    .replace(/!\[(.*?)\][[(].*?[\])]/g, "")
    .replace(/\[(.*?)\][[(].*?[\])]/g, "$1");

  // Remove emphasis and inline code
  output = output
    .replace(/([*_]{1,3})(\S.*?\S{0,1})\1/g, "$2")
    .replace(/(`{3,})(.*?)\1/gm, "$2")
    .replace(/`(.+?)`/g, "$1");

  // Clean up whitespace
  output = output.replace(/\s\s+/g, " ");
  output = output.replace(/\n{2,}/g, "\n\n");

  return output;
}

// Search documentation
async function searchDocs(query: string, limit: number = 10): Promise<SearchResult[]> {
  const cacheData = await loadCache();
  const results: SearchResult[] = [];
  const queryLower = query.toLowerCase();
  const queryTerms = queryLower.split(/\s+/).filter((t) => t.length > 2);

  for (const file of cacheData.files) {
    const contentLower = file.content.toLowerCase();
    let score = 0;

    // Check for exact phrase match
    if (contentLower.includes(queryLower)) {
      score += 100;
    }

    // Check for individual term matches
    for (const term of queryTerms) {
      const regex = new RegExp(term, "gi");
      const matches = contentLower.match(regex);
      if (matches) {
        score += matches.length * 10;
      }
    }

    if (score > 0) {
      // Extract snippet around the first match
      const matchIndex = contentLower.indexOf(queryTerms[0] || queryLower);
      const start = Math.max(0, matchIndex - 100);
      const end = Math.min(file.content.length, matchIndex + 200);
      const snippet = file.content.slice(start, end).trim();

      // Get title from path
      const pathParts = file.path.split("/").filter(Boolean);
      const title = pathParts[pathParts.length - 1]
        ?.replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase()) || "Untitled";

      results.push({
        path: file.path,
        title,
        snippet: `...${snippet}...`,
        score,
      });
    }
  }

  // Sort by score descending
  results.sort((a, b) => b.score - a.score);

  return results.slice(0, limit);
}

// Get page content by path
async function getPageContent(pagePath: string): Promise<{ content: string; frontmatter: Record<string, unknown> } | null> {
  // Normalize path
  let normalizedPath = pagePath.startsWith("/") ? pagePath : `/${pagePath}`;
  normalizedPath = normalizedPath.replace(/\.mdx$/, "");

  const filePath = path.join(docsRoot, "app/_content", `${normalizedPath}.mdx`);

  try {
    const content = await fs.readFile(filePath, "utf-8");
    const { data: frontmatter, content: markdownContent } = matter(content);

    return {
      content: markdownContent,
      frontmatter: frontmatter as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}

// Get navigation structure
async function getNavigation(): Promise<NavItem[]> {
  const contentDir = path.join(docsRoot, "app/_content");

  async function readMetaFile(dir: string): Promise<Record<string, string | { title: string; display?: string }>> {
    const metaPath = path.join(dir, "_meta.json");
    try {
      const data = await fs.readFile(metaPath, "utf-8");
      return JSON.parse(data);
    } catch {
      return {};
    }
  }

  async function buildNavItems(dir: string, basePath: string = ""): Promise<NavItem[]> {
    const meta = await readMetaFile(dir);
    const items: NavItem[] = [];

    for (const [key, value] of Object.entries(meta)) {
      const itemPath = `${basePath}/${key}`;
      const fullPath = path.join(dir, key);

      // Check if it's hidden
      if (typeof value === "object" && value.display === "hidden") {
        continue;
      }

      const title = typeof value === "string" ? value : value.title;

      try {
        const stat = await fs.stat(fullPath);

        if (stat.isDirectory()) {
          const children = await buildNavItems(fullPath, itemPath);
          items.push({
            title,
            path: itemPath,
            children: children.length > 0 ? children : undefined,
          });
        } else {
          // It's a file reference
          items.push({
            title,
            path: itemPath,
          });
        }
      } catch {
        // Check if it's a .mdx file
        try {
          await fs.access(`${fullPath}.mdx`);
          items.push({
            title,
            path: itemPath,
          });
        } catch {
          // Item doesn't exist, skip
        }
      }
    }

    return items;
  }

  const learnNav = await buildNavItems(path.join(contentDir, "learn"), "/learn");
  const buildNav = await buildNavItems(path.join(contentDir, "build"), "/build");

  return [
    { title: "Learn", path: "/learn", children: learnNav },
    { title: "Build", path: "/build", children: buildNav },
  ];
}

// List all pages
async function listAllPages(): Promise<{ path: string; title: string }[]> {
  const cacheData = await loadCache();

  return cacheData.files.map((file) => {
    const pathParts = file.path.split("/").filter(Boolean);
    const title = pathParts[pathParts.length - 1]
      ?.replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase()) || "Untitled";

    return {
      path: file.path,
      title,
    };
  });
}

// Create MCP server
const server = new Server(
  {
    name: "irys-docs-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

// Define tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "search_irys_docs",
        description:
          "Search the Irys documentation for relevant content. Returns matching pages with snippets. Use this to find information about Irys features, SDK usage, guides, and more.",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "The search query to find relevant documentation",
            },
            limit: {
              type: "number",
              description: "Maximum number of results to return (default: 10)",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "get_irys_page",
        description:
          "Get the full content of a specific Irys documentation page by its path. Use this after searching to read the complete documentation.",
        inputSchema: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description:
                "The path to the documentation page (e.g., '/build/d/sdk/setup' or 'learn/what')",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "list_irys_sections",
        description:
          "Get the navigation structure of the Irys documentation. Returns a hierarchical list of all sections and pages.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "list_irys_pages",
        description:
          "List all available documentation pages with their paths and titles.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "search_irys_docs": {
        const query = args?.query as string;
        const limit = (args?.limit as number) || 10;

        if (!query) {
          return {
            content: [
              {
                type: "text",
                text: "Error: query parameter is required",
              },
            ],
          };
        }

        const results = await searchDocs(query, limit);

        if (results.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No results found for "${query}". Try different search terms.`,
              },
            ],
          };
        }

        const formattedResults = results
          .map(
            (r, i) =>
              `${i + 1}. **${r.title}**\n   Path: ${r.path}\n   ${r.snippet}`
          )
          .join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: `Found ${results.length} results for "${query}":\n\n${formattedResults}`,
            },
          ],
        };
      }

      case "get_irys_page": {
        const pagePath = args?.path as string;

        if (!pagePath) {
          return {
            content: [
              {
                type: "text",
                text: "Error: path parameter is required",
              },
            ],
          };
        }

        const page = await getPageContent(pagePath);

        if (!page) {
          return {
            content: [
              {
                type: "text",
                text: `Page not found: ${pagePath}. Use list_irys_pages to see available pages.`,
              },
            ],
          };
        }

        const frontmatterStr =
          Object.keys(page.frontmatter).length > 0
            ? `---\n${JSON.stringify(page.frontmatter, null, 2)}\n---\n\n`
            : "";

        return {
          content: [
            {
              type: "text",
              text: `# Documentation: ${pagePath}\n\n${frontmatterStr}${page.content}`,
            },
          ],
        };
      }

      case "list_irys_sections": {
        const nav = await getNavigation();

        function formatNav(items: NavItem[], indent: number = 0): string {
          return items
            .map((item) => {
              const prefix = "  ".repeat(indent);
              let line = `${prefix}- **${item.title}** (${item.path})`;
              if (item.children && item.children.length > 0) {
                line += "\n" + formatNav(item.children, indent + 1);
              }
              return line;
            })
            .join("\n");
        }

        return {
          content: [
            {
              type: "text",
              text: `# Irys Documentation Structure\n\n${formatNav(nav)}`,
            },
          ],
        };
      }

      case "list_irys_pages": {
        const pages = await listAllPages();

        const formatted = pages
          .map((p) => `- **${p.title}**: ${p.path}`)
          .join("\n");

        return {
          content: [
            {
              type: "text",
              text: `# All Irys Documentation Pages (${pages.length} total)\n\n${formatted}`,
            },
          ],
        };
      }

      default:
        return {
          content: [
            {
              type: "text",
              text: `Unknown tool: ${name}`,
            },
          ],
        };
    }
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error instanceof Error ? error.message : "Unknown error"}`,
        },
      ],
    };
  }
});

// Define resources
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  const pages = await listAllPages();

  return {
    resources: pages.map((page) => ({
      uri: `irys://docs${page.path}`,
      name: page.title,
      description: `Irys documentation page: ${page.path}`,
      mimeType: "text/markdown",
    })),
  };
});

// Handle resource reads
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const uri = request.params.uri;

  if (!uri.startsWith("irys://docs")) {
    throw new Error(`Unknown resource URI: ${uri}`);
  }

  const pagePath = uri.replace("irys://docs", "");
  const page = await getPageContent(pagePath);

  if (!page) {
    throw new Error(`Page not found: ${pagePath}`);
  }

  return {
    contents: [
      {
        uri,
        mimeType: "text/markdown",
        text: page.content,
      },
    ],
  };
});

// Main entry point
async function main() {
  try {
    docsRoot = await findDocsRoot();
    console.error(`Irys Docs MCP Server started. Docs root: ${docsRoot}`);

    const transport = new StdioServerTransport();
    await server.connect(transport);
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

main();
