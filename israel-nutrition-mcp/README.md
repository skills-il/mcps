# israel-nutrition-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


MCP server for Israel's National Nutrition Database (Tzameret), providing access to 4,500+ foods with 74 nutritional components per item. Data is sourced from the Israeli Ministry of Health's official database via [data.gov.il](https://data.gov.il).

## Install

```bash
npx -y @skills-il/israel-nutrition-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-nutrition": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-nutrition-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-nutrition npx -- -y @skills-il/israel-nutrition-mcp
```

## Data Source

The [Tzameret database](https://data.gov.il/dataset/nutrition-database) is maintained by Israel's Ministry of Health and contains comprehensive nutritional information for foods commonly consumed in Israel, including traditional Israeli and Middle Eastern dishes. All nutritional values are per 100g.

## Tools

### search_foods
Search foods by name in Hebrew or English. Returns food name, code, calories, protein, fat, carbs, and fiber for each match.

**Parameters:**
- `query` (required) - Text to search for, e.g. "חומוס" or "bread"
- `limit` (optional) - Max results, default 20

### get_nutrition
Get the full nutritional breakdown (all 74 components) for a specific food, organized by category: macronutrients, vitamins, minerals, and fatty acids.

**Parameters:**
- `food_code` (required) - The smlmitzrach food item code

### get_recipe_ingredients
Get the ingredient list of a recipe/composite food item (for example a cooked dish). For each ingredient it returns the Hebrew and English name, its smlmitzrach code (usable with `get_nutrition`), the quantity and household unit when given (e.g. "3 x יחידה בינונית"), the grams, and its share of the total raw ingredient weight. The share is computed by this server from the grams; the database does not publish a percentage per ingredient. Basic foods (no recipe) return a short "no recipe breakdown" message.

**Parameters:**
- `food_code` (required) - The smlmitzrach food item code of the recipe

Example: `56207228` (bulgur cooked with white beans and tomatoes) returns 6 ingredients, including "שעועית לבנה יבשה / Beans, white, dried (code: 41101130): 1 x כוס, 202 g".

Note: the data.gov.il recipe table keys on the internal food `Code`, not on smlmitzrach. The server resolves the code for you.

### compare_foods
Side-by-side nutritional comparison of 2-5 foods with key difference highlights.

**Parameters:**
- `food_codes` (required) - Array of 2-5 smlmitzrach food codes

### search_by_nutrient
Find foods ranked by a specific nutrient value (highest or lowest). Useful for finding foods rich in protein, calcium, iron, etc.

**Parameters:**
- `nutrient` (required) - Field name like "protein", "calcium", "vitamin_c"
- `order` (optional) - "high" or "low", default "high"
- `limit` (optional) - Max results, default 20

## Installation

```bash
npx -y @skills-il/israel-nutrition-mcp   # one-shot, no global install needed
```

Or run directly with npx:

```bash
npx -y @skills-il/israel-nutrition-mcp
```

## Configuration

Add to your MCP client configuration:

```json
{
  "mcpServers": {
    "israel-nutrition-mcp": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-nutrition-mcp"]
    }
  }
}
```

## Development

```bash
npm install
npm run build
npm start
```

## License

MIT
