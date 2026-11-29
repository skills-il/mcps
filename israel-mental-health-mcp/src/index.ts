#!/usr/bin/env node

/**
 * Israel Mental Health MCP Server
 *
 * Provides access to Israeli Ministry of Health mental health data:
 * community clinics, psychiatric services, and quality metrics.
 *
 * Data source: data.gov.il (official government open data portal)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  TOOL_ANNOTATIONS,
  findClinicsSchema,
  findClinics,
  getClinicDetailsSchema,
  getClinicDetails,
  findByTherapySchema,
  findByTherapy,
  findBySpecializationSchema,
  findBySpecialization,
  getQualityMetricsSchema,
  getQualityMetrics,
} from "./tools.js";

const server = new McpServer({
  name: "israel-mental-health-mcp",
  version: "1.0.3",
});

// The Ministry of Health withdrew the clinics dataset from data.gov.il (HTTP 404
// as of 2026-11-29, no replacement published). The four clinic tools stay
// registered so they recover automatically if it is re-published, but their
// descriptions say up front that they currently return a withdrawal notice.
const CLINICS_UNAVAILABLE =
  "CURRENTLY UNAVAILABLE: the Ministry of Health withdrew the clinics dataset from data.gov.il, " +
  "so this tool returns an error (isError) explaining the withdrawal and pointing to the official " +
  "list at https://www.gov.il/he/pages/mental-clinics . Prefer get_quality_metrics, which still works. ";

// --- Tool Registration ---

server.tool(
  "find_clinics",
  CLINICS_UNAVAILABLE +
    "Search mental health clinics across Israel by city, HMO (kupat cholim), or target audience. " +
    "Returns clinic names, addresses, phone numbers, and wait times. " +
    "Data from the Israeli Ministry of Health via data.gov.il.",
  findClinicsSchema.shape,
  TOOL_ANNOTATIONS,
  async (params) => {
    try {
      const result = await findClinics(findClinicsSchema.parse(params));
      return { content: [{ type: "text" as const, text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }
);

server.tool(
  "get_clinic_details",
  CLINICS_UNAVAILABLE +
    "Get full details for a specific mental health clinic including all therapy types, " +
    "specializations, wait times, and ownership information. " +
    "Search by clinic name in Hebrew.",
  getClinicDetailsSchema.shape,
  TOOL_ANNOTATIONS,
  async (params) => {
    try {
      const result = await getClinicDetails(getClinicDetailsSchema.parse(params));
      return { content: [{ type: "text" as const, text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }
);

server.tool(
  "find_by_therapy",
  CLINICS_UNAVAILABLE +
    "Find mental health clinics offering a specific therapy type " +
    "(e.g. CBT, DBT, trauma therapy, psychodynamic). " +
    "Optionally filter by city.",
  findByTherapySchema.shape,
  TOOL_ANNOTATIONS,
  async (params) => {
    try {
      const result = await findByTherapy(findByTherapySchema.parse(params));
      return { content: [{ type: "text" as const, text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }
);

server.tool(
  "find_by_specialization",
  CLINICS_UNAVAILABLE +
    "Find mental health clinics specializing in a specific condition " +
    "(e.g. eating disorders, addictions, PTSD, anxiety, depression). " +
    "Optionally filter by city.",
  findBySpecializationSchema.shape,
  TOOL_ANNOTATIONS,
  async (params) => {
    try {
      const result = await findBySpecialization(
        findBySpecializationSchema.parse(params)
      );
      return { content: [{ type: "text" as const, text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }
);

server.tool(
  "get_quality_metrics",
  "Get quality measurement data for mental health services in Israel. " +
    "Available metrics: treatment_plan (documented plan within 5 days), " +
    "discharge_summary, community_appointment, long_term_plan, lipid_profile. " +
    "Data from Ministry of Health quality indicators.",
  getQualityMetricsSchema.shape,
  TOOL_ANNOTATIONS,
  async (params) => {
    try {
      const result = await getQualityMetrics(
        getQualityMetricsSchema.parse(params)
      );
      return { content: [{ type: "text" as const, text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  }
);

// --- Start Server ---

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error starting server:", error);
  process.exit(1);
});
