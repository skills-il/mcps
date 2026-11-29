# supermarket-prices-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


An MCP (Model Context Protocol) server that provides access to Israeli supermarket price data from the government-mandated Price Transparency Law.

## Install

```bash
npx -y @skills-il/supermarket-prices-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "supermarket-prices": {
      "command": "npx",
      "args": ["-y", "@skills-il/supermarket-prices-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add supermarket-prices npx -- -y @skills-il/supermarket-prices-mcp
```

## Background

Under Israel's 2014 Food Act (Price Transparency in the Food Industry), all supermarket chains with 3 or more stores are required to publish their product prices, promotions, and store information as XML files daily. This data is publicly accessible.

This MCP server wraps that public data, making it queryable through standard MCP tools. It lists 33 supermarket chains including Shufersal, Rami Levy, Yeinot Bitan, Osher Ad, Victory, Tiv Taam, and many more.

## Data Sources

The price transparency data is published in three ways:

| Source Type | Example Chains | Access |
|-------------|---------------|--------|
| **Web portals** | Shufersal | Direct HTTP (this MCP fetches directly) |
| **PublishPrice portals** | Yeinot Bitan/Carrefour | Direct HTTP (this MCP fetches directly) |
| **FTP feeds** | Rami Levy, Victory, Tiv Taam, and ~25 others | FTP at `url.retail.publishedprices.co.il` |

For FTP-based chains, this MCP provides connection details and guidance on using the [OpenIsraeliSupermarkets](https://github.com/OpenIsraeliSupermarkets) Python scraper or the [Kaggle dataset](https://www.kaggle.com/datasets/erlichsefi/israeli-supermarkets-2024) (updated daily).

## Tools

| Tool | Description |
|------|-------------|
| `list_chains` | List the 33 registered Israeli supermarket chains, their IDs, data feed types, and access URLs |
| `get_chain_files` | Browse published price/promo/store files from Shufersal or Yeinot Bitan/Carrefour, with the publication date and time parsed from each file name |
| `search_products` | Search for products by name (Hebrew/English) or barcode in a price XML file |
| `compare_prices` | Compare a product's price across multiple chains/stores |
| `get_store_data` | Get store locations, addresses, and cities. `city_filter` takes a Hebrew or English city name (mapped to the numeric CBS locality code the files actually contain) or a CBS code such as `5000` |
| `get_promotions` | Get promotions with validity dates, deal ("2 for 16.00 ILS", "5% off", free item), coupon/club flags, and eligible barcodes. `query` matches the description or an exact barcode |
| `get_xml_schema_info` | Reference documentation for the XML data schema and field definitions |

### Typical Workflow

1. **`list_chains`** to see all available chains and their access methods
2. **`get_chain_files`** with a chain key and file type to browse available data files
3. **`search_products`** with an XML file URL and a product name to find items
4. **`compare_prices`** with multiple XML URLs and a barcode to compare across stores
5. **`get_promotions`** to check current sales and discounts

## Installation

```bash
npm install
npm run build
```

## Configuration

### Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "supermarket-prices": {
      "command": "npx", "args": ["-y", "@skills-il/supermarket-prices-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add supermarket-prices npx -- -y @skills-il/supermarket-prices-mcp
```

## XML Data Schema

Element names below are as they appear in the live files (checked 2026-11-29 against Shufersal and Carrefour/Yeinot Bitan). `get_xml_schema_info` returns the full list.

### Price Files (PriceFull / Price)

Each `<Item>` contains, among others:
- `ItemCode` -- Product barcode
- `ItemName` -- Product name (Hebrew)
- `ItemPrice` -- Price in ILS
- `UnitOfMeasurePrice` -- Price per standard unit
- `ManufactureName`, `ManufactureItemDescription` -- Manufacturer and description
- `Quantity`, `UnitOfMeasure` -- Package size
- `PriceUpdateTime` -- When the price last changed

### Promotion Files (PromoFull / Promo)

Each `<Promotion>` contains `PromotionID`, `PromotionDescription`, `PromotionStartDateTime`, `PromotionEndDateTime`, `PromotionStartHour`, `PromotionEndHour`, `ClubID`, `AdditionalIsCoupon` and more, plus nested `<Groups><Group>` (`MinPurchaseAmount`, `DiscountType`) with `<PromotionItems><PromotionItem>` (`ItemCode`, `MinQty`, `DiscountRate`, `DiscountedPrice`, `RewardType`).

- `DiscountRate` is a percentage in plain units (`5` = 5%, `32.20` = 32.2%), verified by comparing promo and shelf prices for the same store.
- `DiscountedPrice` is the total promo price for `MinQty` units (`MinQty` 2, `DiscountedPrice` 8.00 = 2 for 8 ILS).

### Store Files

Each `<Store>` contains `StoreID`, `StoreName`, `Address`, `City`, `ZIPCode`, `StoreType`, `BikoretNo`. `City` is a numeric CBS locality code (for example `5000` = Tel Aviv - Yafo), not a name. The server ships a snapshot of the CBS localities list from data.gov.il to translate names and codes.

### File names

`{Type}{ChainID}-{SubChainID}-{StoreID}-{YYYYMMDD}-{HHMMSS}.gz`, for example `PriceFull7290027600007-001-357-20261129-034000.gz`. Some older Cerberus files use `{Type}{ChainID}-{StoreID}-{YYYYMMDDHHmm}`.

## Limitations

- Only Shufersal and Yeinot Bitan/Carrefour are fetched directly. FTP chains get connection details only.
- Shufersal download URLs are signed and expire after about an hour. Call `get_chain_files` again for a fresh URL.
- `RewardType` and `DiscountType` are numeric codes whose meaning is not stated in the files; they are not interpreted. `MinPurchaseAmount` is shown as published.
- A store whose `City` code is missing from the CBS snapshot (a handful in Shufersal's file) shows the raw code and matches only a numeric filter or the address.

## Related Projects

- [OpenIsraeliSupermarkets](https://github.com/OpenIsraeliSupermarkets) -- Community tools for scraping and parsing the raw data
- [israeli-supermarket-scarpers](https://github.com/OpenIsraeliSupermarkets/israeli-supermarket-scarpers) -- Python scraper package (`pip install il-supermarket-scraper`)
- [israeli-supermarket-parsers](https://github.com/OpenIsraeliSupermarkets/israeli-supermarket-parsers) -- Python parser for the XML data
- [Kaggle Dataset](https://www.kaggle.com/datasets/erlichsefi/israeli-supermarkets-2024) -- Daily-updated aggregated dataset

## License

MIT
