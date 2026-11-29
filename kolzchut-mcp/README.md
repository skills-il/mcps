# Kolzchut MCP Server

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


MCP server for [Kolzchut (All-Rights / כל-זכות)](https://www.kolzchut.org.il), Israel's authoritative knowledge base for rights and entitlements. Provides AI agents with access to thousands of structured articles covering rights for new immigrants (olim), tax benefits, housing, health insurance, employment, disability, elderly care, and more.

## Install

```bash
npx -y @skills-il/kolzchut-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "kolzchut": {
      "command": "npx",
      "args": ["-y", "@skills-il/kolzchut-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add kolzchut npx -- -y @skills-il/kolzchut-mcp
```

## Features

- **Full-text search** across all Kolzchut rights articles in Hebrew and English
- **Article retrieval** with wikitext or plain text output
- **Section-level reading** for targeted information extraction
- **Category browsing** to discover rights by topic area
- **No authentication required** - uses the public MediaWiki API

## Tools

| Tool | Description |
|------|-------------|
| `kolzchut_search_rights` | Search rights articles by keyword |
| `kolzchut_get_article` | Get full article content by title |
| `kolzchut_get_article_sections` | List section headings of an article |
| `kolzchut_get_article_section` | Read a specific section by index |
| `kolzchut_list_category_members` | List articles in a rights category |
| `kolzchut_list_categories` | Browse available rights categories |

## Installation

```bash
npm install
npm run build
```

## Usage

### Claude Code / Claude Desktop

Add to your MCP configuration:

```json
{
  "mcpServers": {
    "kolzchut": {
      "command": "npx", "args": ["-y", "@skills-il/kolzchut-mcp"]
    }
  }
}
```

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## Example Queries

- "What tax benefits do new immigrants get in Israel?"
- "Search for housing rights for olim"
- "What are the rights of people with disabilities in Israel?"
- "List all categories related to employment"

## Data Source

All data comes from [kolzchut.org.il](https://www.kolzchut.org.il), maintained by the Kolzchut (All-Rights) non-profit organization. Content is licensed under Creative Commons BY-NC-SA 2.5 IL (as reported by the site's own API).

The server calls the public MediaWiki API at `https://www.kolzchut.org.il/w/he/api.php`. No API key is needed.

## Troubleshooting

kolzchut.org.il is behind Cloudflare, which sometimes answers automated requests with a `403` challenge page. The server retries these (and `429` / `5xx` responses), making up to 3 attempts with a short backoff. If a tool still returns `blocked by the site's Cloudflare bot check`, wait a minute and try again.

**Known limitation:** some networks are challenged on every request, and retrying does not help there. If that happens consistently, try the server from a different network. The articles themselves stay readable in a browser at [kolzchut.org.il](https://www.kolzchut.org.il).

Article titles that are redirects (for example `אבטלה`) are followed automatically, so `kolzchut_get_article` returns the target article.

## License

MIT
