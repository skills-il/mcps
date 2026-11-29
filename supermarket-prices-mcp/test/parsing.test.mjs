#!/usr/bin/env node
/**
 * Deterministic tests for the 1.3.0 parsing fixes. Fixtures are copied from
 * live Shufersal / Carrefour / Cerberus files fetched 2026-11-29.
 * Run: node test/parsing.test.mjs (after `npm run build`).
 */
import {
  parseFileTimestamp,
  resolveCityFilter,
  storeMatchesCity,
  localityName,
  parsePromotions,
  formatPromotion,
  describeReward,
  parsePriceItems,
} from "../dist/tools.js";
import { decodeText, extractXmlElements } from "../dist/client.js";

let failed = 0, passed = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  PASS  ${label}`); }
  else { failed++; console.log(`  FAIL  ${label}\n        expected ${e}, got ${a}`); }
}

console.log("\nparseFileTimestamp (was '7290-02-76')");
eq(parseFileTimestamp("PriceFull7290027600007-001-357-20261129-034000.gz"), "2026-11-29 03:40", "Shufersal PriceFull");
eq(parseFileTimestamp("Stores7290027600007-000-20261129-020.gz"), "2026-11-29", "Shufersal Stores (truncated time)");
eq(parseFileTimestamp("Price7290055700007-001-002-20261129-080001.gz"), "2026-11-29 08:00", "Carrefour Price");
eq(parseFileTimestamp("pricefull7290058140886-039-202610120515.gz"), "2026-10-12 05:15", "Cerberus legacy YYYYMMDDHHmm");
eq(parseFileTimestamp("Stores7290103152017-000-20261127-080500.xml"), "2026-11-27 08:05", "Cerberus Stores .xml");
eq(parseFileTimestamp("PriceFull7290027600007-001-357-20261129-034000.gz?sv=1&sig=x"), "2026-11-29 03:40", "query string ignored");
eq(parseFileTimestamp("garbage.gz"), "unknown", "no date -> unknown");

console.log("\ncity filter (CBS codes)");
eq(localityName("5000")?.he, "תל אביב - יפו", "5000 -> Tel Aviv - Yafo");
eq(resolveCityFilter("תל אביב").has(5000), true, "'תל אביב' resolves to 5000");
eq(resolveCityFilter("haifa").has(4000), true, "'haifa' resolves to 4000");
eq(storeMatchesCity("5000", "דיזנגוף 1", "תל אביב", resolveCityFilter("תל אביב")), true, "numeric City matches name filter");
eq(storeMatchesCity("4000", "הנמל 1", "תל אביב", resolveCityFilter("תל אביב")), false, "Haifa store rejected");
eq(storeMatchesCity("5000", "", "5000", resolveCityFilter("5000")), true, "numeric filter matches code");
eq(storeMatchesCity("תל אביב", "", "תל אביב", resolveCityFilter("תל אביב")), true, "name-valued City still matches");

console.log("\nXML exact tag matching");
eq(extractXmlElements("<PromotionStartDateTime>2026-11-08T00:00:00.000</PromotionStartDateTime>", "PromotionStartDate"), [], "no prefix match");
eq(extractXmlElements("<A><PromotionStartHour /><PromotionStartHour>00:01:00.000</PromotionStartHour></A>", "PromotionStartHour"), ["", "00:01:00.000"], "self-closing yields ''");

console.log("\nUTF-16LE decoding (Carrefour Stores)");
const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<City>7100</City>", "utf16le")]);
eq(decodeText(u16), "<City>7100</City>", "BOM FF FE decoded as UTF-16LE");

console.log("\nprice items");
const items = parsePriceItems(`<Root><Items><Item><PriceUpdateTime>2025-12-30T07:37:00</PriceUpdateTime><ItemCode>10900302814</ItemCode><ManufactureName>X</ManufactureName><ItemPrice>10.00</ItemPrice></Item></Items></Root>`);
eq([items.length, items[0].PriceUpdateTime, items[0].ManufactureName], [1, "2025-12-30T07:37:00", "X"], "PriceUpdateTime + ManufactureName read");

console.log("\npromotions");
const promoXml = `<Root><Promotions>
<Promotion><PromotionID>1</PromotionID><PromotionDescription>תו זהב 5% הנחה מותג שופרסל</PromotionDescription>
<PromotionStartDateTime>2026-11-01T00:00:00.000</PromotionStartDateTime><PromotionEndDateTime>2026-12-11T23:59:00.000</PromotionEndDateTime>
<PromotionStartHour /><MinNoOfItemOffered>10</MinNoOfItemOffered><ClubID>0 - כלל הלקוחות</ClubID>
<Groups><Group><GroupID>1</GroupID><MinPurchaseAmount></MinPurchaseAmount><DiscountType>0</DiscountType><PromotionItems>
<PromotionItem><ItemCode>6935325410118</ItemCode><RewardType>2</RewardType><MinQty>1.00</MinQty><DiscountRate>5</DiscountRate><DiscountedPrice>5.61</DiscountedPrice></PromotionItem>
</PromotionItems></Group></Groups></Promotion>
<Promotion><PromotionID>2</PromotionID><PromotionDescription>בגט</PromotionDescription><Groups><Group><PromotionItems>
<PromotionItem><ItemCode>3560071363918</ItemCode><MinQty>2</MinQty><DiscountRate>32.20</DiscountRate><DiscountedPrice>8.00</DiscountedPrice></PromotionItem>
</PromotionItems></Group></Groups></Promotion>
</Promotions></Root>`;
const promos = parsePromotions(promoXml);
eq(promos.length, 2, "2 promotions (not confused by <Promotions>/<PromotionID>)");
const text = formatPromotion(promos[0]).join("\n");
eq(text.includes("5% off") && !text.includes("5 ILS"), true, "5% shown as percent, not '5 ILS'");
eq(text.includes("Valid: 2026-11-01 00:00 to 2026-12-11 23:59"), true, "validity printed");
eq(text.includes("Club"), false, "ClubID 0 (all customers) not shown as a club restriction");
eq(formatPromotion({header:{},id:"3",description:"",groups:[],items:[{ItemCode:"1",MinQty:"1",DiscountRate:"5",DiscountedPrice:"5.61"},{ItemCode:"2",MinQty:"1",DiscountRate:"5",DiscountedPrice:"4.66"}]}).includes("  Deal: 5% off (promo price varies by item)"), true, "uniform rate collapses");
eq(describeReward(promos[1].items[0]), "2 for 8.00 ILS (32.2% off the regular price)", "multi-buy deal");
eq(describeReward({ MinQty: "1.00", DiscountRate: "100", DiscountedPrice: "0.00" }), "free item (100% off)", "gift");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
