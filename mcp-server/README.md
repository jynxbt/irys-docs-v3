# Irys Docs MCP Server

A Model Context Protocol (MCP) server that provides AI assistants with access to the Irys documentation.

## Features

- **Search Documentation**: Full-text search across all Irys docs
- **Read Pages**: Get the complete content of any documentation page
- **Browse Structure**: Navigate the documentation hierarchy
- **List All Pages**: See all available documentation pages

## Installation

```bash
cd mcp-server
npm install
npm run build
```

## Usage

### With Claude Desktop

Add to your Claude Desktop configuration (`~/.config/claude/claude_desktop_config.json` on Linux, `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "irys-docs": {
      "command": "node",
      "args": ["/path/to/irys-docs-v3/mcp-server/dist/index.js"]
    }
  }
}
```

### With Claude Code

```bash
claude mcp add irys-docs node /path/to/irys-docs-v3/mcp-server/dist/index.js
```

### Development Mode

```bash
npm run dev
```

## Available Tools

### `search_irys_docs`

Search the Irys documentation for relevant content.

**Parameters:**
- `query` (required): The search query
- `limit` (optional): Maximum number of results (default: 10)

**Example:**
```
Search for "upload files"
```

### `get_irys_page`

Get the full content of a specific documentation page.

**Parameters:**
- `path` (required): The path to the documentation page (e.g., `/build/d/sdk/setup`)

**Example:**
```
Get page at /build/d/features/tags
```

### `list_irys_sections`

Get the hierarchical navigation structure of the documentation.

**Example:**
```
Show me the documentation structure
```

### `list_irys_pages`

List all available documentation pages with paths and titles.

**Example:**
```
List all Irys documentation pages
```

## Resources

The server also exposes documentation pages as MCP resources with URIs like:
- `irys://docs/build/d/sdk/setup`
- `irys://docs/learn/what`

## Documentation Coverage

The MCP server provides access to all 87+ MDX documentation files covering:

- **Learn Section**: Conceptual documentation about Irys
  - What is Irys
  - Why use Irys (Verifiability, IrysVM, Programmable Data)
  - Protocol Overview (consensus, transactions, ledgers)
  - Network Overview (bundling, gateway, contracts)
  - Mining on Irys

- **Build Section**: Developer documentation
  - SDK (setup, payment, upload, utils, chunked-uploader)
  - REST API (general, account, price, transactions)
  - Storage CLI (installation, commands)
  - Guides (uploading NFTs, AI prompts, etc.)
  - Features (tags, transaction IDs, receipts, mutability, etc.)
  - Programmability (JavaScript SDK, testnet connection)

## License

MIT
