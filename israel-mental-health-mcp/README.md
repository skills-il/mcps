# israel-mental-health-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


An MCP (Model Context Protocol) server for Israeli mental health service data: quality metrics for psychiatric services, plus clinic-lookup tools that are currently unavailable because the clinics dataset was withdrawn upstream (see Data Sources). Based on official Ministry of Health data published on [data.gov.il](https://data.gov.il).

> **Important:** This server provides publicly available government data for informational purposes only. It does not constitute medical advice, diagnosis, or treatment recommendations. If you or someone you know is in a mental health crisis, please contact emergency services (Magen David Adom: 101) or the national mental health hotline (1-800-363-363).

## Install

```bash
npx -y @skills-il/israel-mental-health-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-mental-health": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-mental-health-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-mental-health npx -- -y @skills-il/israel-mental-health-mcp
```

## Tools

| Tool | Description |
|------|-------------|
| `find_clinics` | **Currently unavailable** (dataset withdrawn). Search mental health clinics by city, HMO, or target audience |
| `get_clinic_details` | **Currently unavailable** (dataset withdrawn). Full details for a specific clinic |
| `find_by_therapy` | **Currently unavailable** (dataset withdrawn). Clinics offering a specific therapy type |
| `find_by_specialization` | **Currently unavailable** (dataset withdrawn). Clinics specializing in a condition |
| `get_quality_metrics` | Quality measurement data for mental health services (works) |

The four clinic tools return an error (`isError: true`) with a bilingual explanation and a link to the official Ministry of Health list.

## Data Sources

All data comes from the Israeli Ministry of Health via the data.gov.il open data portal:

- **Mental Health Clinics**: Full directory of community mental health clinics with HMO affiliation, services, wait times, and contact info.
  > **Withdrawn upstream.** In 2026 the Ministry of Health removed this dataset
  > from data.gov.il (package `mentalhealthclinics`). Both the resource and its
  > package first returned HTTP 403 and, as of 2026-11-29, return HTTP 404. No
  > replacement dataset has been published on data.gov.il. Its data reflected wait times only as of
  > Jan-Feb 2018. The clinic-lookup tools (`find_clinics`, `get_clinic_details`,
  > `find_by_therapy`, `find_by_specialization`) therefore return a clear
  > explanation pointing to the current official list at
  > <https://www.gov.il/he/pages/mental-clinics>, and will recover automatically
  > if the dataset is ever re-published. `get_quality_metrics` is unaffected.
- **Quality Metrics**: Five quality indicators including treatment plan documentation, discharge summaries, community follow-up appointments, long-term hospitalization plans, and lipid profile measurements

## Installation

```bash
npx -y @skills-il/israel-mental-health-mcp   # one-shot, no global install needed
```

Or clone and build from source:

```bash
git clone <repo-url>
cd israel-mental-health-mcp
npm install
npm run build
```

## Configuration

### Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-mental-health-mcp": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-mental-health-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-mental-health-mcp -- npx -y @skills-il/israel-mental-health-mcp
```

## API

No authentication required. The server uses the free government open data API at `data.gov.il`.

Rate limited to 10 requests per second.

## License

MIT
