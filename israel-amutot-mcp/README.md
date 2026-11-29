# israel-amutot-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


MCP server for the Israeli non-profit registry: amutot, public benefit companies (חלצ), foreign donations, and management certificates. Data from the `moj-amutot` dataset on [data.gov.il](https://data.gov.il/) (Ministry of Justice).

## Install

```bash
npx -y @skills-il/israel-amutot-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-amutot": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-amutot-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-amutot npx -- -y @skills-il/israel-amutot-mcp
```

## Tools

- `search_amuta`: Search amutot (Israeli non-profits) by name or registration number.
- `get_amuta_details`: Get full registry record for an amuta by ID.
- `count_amutot`: Count amutot, optionally filtered by status (e.g. `רשומה`, `נמחקה`), activity classification and city.
- `search_by_activity`: Find amutot by main activity classification (`סיווג פעילות ענפי`), optionally in a city. Accepts a unique part of the classification, e.g. `חינוך`, `בריאות`, `סביבה`, `דת`, `שירותי רווחה`; unknown values return an error listing the 13 valid classifications.
- `get_financial_info`: Latest financial year data: revenue, expenses, volunteers, employees.
- `search_foreign_donations`: Foreign donations declared by Israeli amutot.
- `get_amuta_donation_summary`: Total ILS amount, per-year totals and unique donors across ALL foreign political entity donations of an amuta (lists the 100 most recent).
- `check_management_certificate`: Proper management certificate (אישור ניהול תקין) history for an amuta, per year.
- `search_certificates`: Search certificate records for a year, optionally by approval status (`נחתם אישור`, `אין אישור`, `מבוטל`, `בבדיקה מקצועית`).
- `search_public_benefit_company`: Search registered public benefit companies (חלצ).
- `get_public_benefit_company_details`: Full record for a חלצ by registration number.

See `src/tools.ts` for parameter schemas and field-by-field documentation.

## Data notes

- data.gov.il stores `"` and `,` inside Hebrew text as `~` (e.g. `(ע~ר)`, `חינוך~ השכלה והכשרה מקצועית`). The server normalises this when matching activity and status values; record text is returned as stored.
- City filters are exact match against the registry spelling (e.g. `תל אביב - יפו`).
- Foreign donation dates are the report date (`תאריך דיווח התרומה`); the dataset has no receipt-date column.

## Data source

[data.gov.il](https://data.gov.il/) CKAN DataStore: no API key required.

## Local development

```bash
git clone https://github.com/skills-il/mcps.git
cd mcps/israel-amutot-mcp
npm install
npm run build
node dist/index.js
```

## License

MIT
